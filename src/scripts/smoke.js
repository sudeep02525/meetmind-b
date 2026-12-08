const assert = require("assert");
const mongoose = require("mongoose");
const { app } = require("../app");
const { connectDB, disconnectDB } = require("../db/connect");
const { Meeting, Transcript, Insight } = require("../models");
const { MEETING_STATUSES, DECISION_STATUSES, ACTION_ITEM_STATUSES } = require("../constants/enums");

const TEST_URI = process.env.SMOKE_MONGODB_URI || "mongodb://127.0.0.1:27017/meetmind_smoke_test";

class CookieJar {
  constructor() {
    this.cookies = new Map();
  }

  ingest(response) {
    const setCookies = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
    for (const raw of setCookies) {
      const [pair] = raw.split(";");
      const eqIdx = pair.indexOf("=");
      if (eqIdx === -1) continue;
      const name = pair.slice(0, eqIdx).trim();
      const val = pair.slice(eqIdx + 1).trim();
      if (!val) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, val);
      }
    }
  }

  header() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

async function apiReq(baseUrl, jar, method, path, { body, headers = {}, rawBody } = {}) {
  const reqHeaders = { ...headers };
  if (jar) {
    const cookieHeader = jar.header();
    if (cookieHeader) reqHeaders.Cookie = cookieHeader;
  }

  let payload = rawBody;
  if (body !== undefined && !rawBody) {
    reqHeaders["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: reqHeaders,
    body: payload,
  });

  if (jar) jar.ingest(res);
  const contentType = res.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await res.json() : await res.arrayBuffer();
  return { status: res.status, headers: res.headers, data };
}

async function runSmoke() {
  await connectDB(TEST_URI);
  await mongoose.connection.dropDatabase();

  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;

  try {
    console.log(`[Smoke] Running against ${baseUrl}`);

    // 1. Health
    const health = await apiReq(baseUrl, null, "GET", "/health");
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.data.success, true);

    // 2. Register company A
    const adminJar = new CookieJar();
    const reg = await apiReq(baseUrl, adminJar, "POST", "/auth/register-company", {
      body: {
        companyName: "Alpha Corp",
        adminName: "Alice Admin",
        email: "alice@alpha.test",
        password: "Password123",
      },
    });
    assert.strictEqual(reg.status, 201);
    assert.strictEqual(adminJar.cookies.get("mm_session"), "1");
    assert.ok(adminJar.cookies.get("accessToken"));
    assert.ok(adminJar.cookies.get("refreshToken"));

    // 3. Auth /me & refresh rotation
    const me = await apiReq(baseUrl, adminJar, "GET", "/auth/me");
    assert.strictEqual(me.status, 200);
    assert.strictEqual(me.data.data.user.role, "company_admin");

    const oldRefresh = adminJar.cookies.get("refreshToken");
    const ref = await apiReq(baseUrl, adminJar, "POST", "/auth/refresh");
    assert.strictEqual(ref.status, 200);
    assert.notStrictEqual(adminJar.cookies.get("refreshToken"), oldRefresh);

    // 4. Invite + accept invite
    const inviteRes = await apiReq(baseUrl, adminJar, "POST", "/users/invite", {
      body: { name: "Bob Member", email: "bob@alpha.test", role: "member" },
    });
    assert.strictEqual(inviteRes.status, 201);
    const inviteUrl = new URL(inviteRes.data.data.inviteLink);
    const inviteToken = inviteUrl.pathname.split("/").pop();

    const memberJar = new CookieJar();
    const acceptRes = await apiReq(baseUrl, memberJar, "POST", "/users/accept-invite", {
      body: { token: inviteToken, name: "Bob Member", password: "Password123" },
    });
    assert.strictEqual(acceptRes.status, 200);
    assert.strictEqual(acceptRes.data.data.user.role, "member");
    const bobId = acceptRes.data.data.user._id;

    // 5. Create project + add Bob
    const projRes = await apiReq(baseUrl, adminJar, "POST", "/projects", {
      body: { name: "Website", key: "WEB", description: "Main site" },
    });
    assert.strictEqual(projRes.status, 201);
    const projectId = projRes.data.data.project._id;

    // Non-member Bob gets 403 PROJECT_ACCESS_DENIED
    const denied = await apiReq(baseUrl, memberJar, "GET", `/projects/${projectId}`);
    assert.strictEqual(denied.status, 403);
    assert.strictEqual(denied.data.code, "PROJECT_ACCESS_DENIED");

    const addMem = await apiReq(baseUrl, adminJar, "POST", `/projects/${projectId}/members`, {
      body: { userId: bobId, role: "member" },
    });
    assert.strictEqual(addMem.status, 201);

    // 6. Cross-company isolation returns 404
    const companyBJar = new CookieJar();
    await apiReq(baseUrl, companyBJar, "POST", "/auth/register-company", {
      body: {
        companyName: "Beta Corp",
        adminName: "Ben Admin",
        email: "ben@beta.test",
        password: "Password123",
      },
    });
    const crossCompany = await apiReq(baseUrl, companyBJar, "GET", `/projects/${projectId}`);
    assert.strictEqual(crossCompany.status, 404);
    assert.strictEqual(crossCompany.data.code, "NOT_FOUND");

    // 7. Create manual task + status update + summary
    const taskRes = await apiReq(baseUrl, adminJar, "POST", "/tasks", {
      body: {
        projectId,
        title: "Build navbar",
        assigneeId: bobId,
        priority: "high",
      },
    });
    assert.strictEqual(taskRes.status, 201);
    assert.strictEqual(taskRes.data.data.task.code, "WEB-1");
    const taskId = taskRes.data.data.task._id;

    const statusRes = await apiReq(baseUrl, memberJar, "PATCH", `/tasks/${taskId}/status`, {
      body: { status: "done" },
    });
    assert.strictEqual(statusRes.status, 200);
    assert.ok(statusRes.data.data.task.completedAt);

    // 8. Seed a draft_ready meeting in test DB, test insights patch, idempotent approve, PDF & search
    const meeting = await Meeting.create({
      companyId: me.data.data.company._id,
      projectId,
      title: "Architecture Sync",
      status: MEETING_STATUSES.DRAFT_READY,
      stageMessage: "Draft ready for review",
      progress: 100,
      transcriptReady: true,
      insightsReady: true,
      createdBy: me.data.data.user._id,
      consentAccepted: true,
    });

    await Transcript.create({
      meetingId: meeting._id,
      companyId: me.data.data.company._id,
      language: "en-IN",
      segments: [{ segId: "s0", index: 0, startMs: 0, endMs: 4000, speaker: "SPEAKER_00", text: "Bob will deploy API by Friday." }],
      fullText: "Bob will deploy API by Friday.",
      provider: "seed",
    });

    const insight = await Insight.create({
      meetingId: meeting._id,
      companyId: me.data.data.company._id,
      summary: "Team agreed Bob will deploy the API.",
      decisions: [
        {
          text: "Bob deploys API by Friday",
          status: DECISION_STATUSES.DRAFT,
          confidence: 0.9,
          evidence: [{ segId: "s0", quote: "Bob will deploy API by Friday.", startMs: 0, speaker: "SPEAKER_00" }],
        },
      ],
      actionItems: [
        {
          title: "Deploy API to staging",
          ownerUserId: bobId,
          ownerNameRaw: "Bob",
          priority: "high",
          status: ACTION_ITEM_STATUSES.DRAFT,
          evidence: [{ segId: "s0", quote: "Bob will deploy API by Friday.", startMs: 0, speaker: "SPEAKER_00" }],
        },
        {
          title: "Missing owner item",
          ownerUserId: null,
          status: ACTION_ITEM_STATUSES.APPROVED,
        },
      ],
    });

    // Member cannot edit insights
    const memberEdit = await apiReq(baseUrl, memberJar, "PATCH", `/meetings/${meeting._id}/insights`, {
      body: { summary: "Hack" },
    });
    assert.strictEqual(memberEdit.status, 403);

    // Admin approves meeting (passing edits in approve body)
    const approve1 = await apiReq(baseUrl, adminJar, "POST", `/meetings/${meeting._id}/approve`, {
      body: {
        decisions: [{ _id: String(insight.decisions[0]._id), status: "confirmed" }],
        actionItems: [{ _id: String(insight.actionItems[0]._id), status: "approved" }],
      },
    });
    assert.strictEqual(approve1.status, 200);
    assert.strictEqual(approve1.data.data.tasks.length, 1);
    assert.strictEqual(approve1.data.data.tasks[0].code, "WEB-2");
    assert.strictEqual(approve1.data.data.skipped.length, 1);

    // Idempotent second approve creates 0 duplicates
    const approve2 = await apiReq(baseUrl, adminJar, "POST", `/meetings/${meeting._id}/approve`, {
      body: {},
    });
    assert.strictEqual(approve2.status, 200);
    assert.strictEqual(approve2.data.data.tasks.length, 1);
    assert.strictEqual(approve2.data.data.tasks[0].code, "WEB-2");

    // PDF & Search
    const pdfRes = await apiReq(baseUrl, memberJar, "GET", `/meetings/${meeting._id}/mom.pdf`);
    assert.strictEqual(pdfRes.status, 200);
    assert.ok(pdfRes.headers.get("content-type").includes("application/pdf"));

    const searchRes = await apiReq(baseUrl, memberJar, "GET", "/search?q=Deploy");
    assert.strictEqual(searchRes.status, 200);
    assert.ok(searchRes.data.data.tasks.length >= 1);

    // Notifications
    const unread = await apiReq(baseUrl, memberJar, "GET", "/notifications/unread-count");
    assert.strictEqual(unread.status, 200);
    assert.ok(unread.data.data.count >= 2);

    // Logout clears mm_session
    const logoutRes = await apiReq(baseUrl, adminJar, "POST", "/auth/logout");
    assert.strictEqual(logoutRes.status, 200);
    assert.strictEqual(adminJar.cookies.get("mm_session"), undefined);

    console.log("[Smoke] ALL CHECKS PASSED");
  } finally {
    await mongoose.connection.dropDatabase().catch(() => {});
    await disconnectDB();
    server.close();
  }
}

runSmoke().catch((err) => {
  console.error("[SmokeFailed]", err);
  process.exit(1);
});
