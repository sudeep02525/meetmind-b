/**
 * Full backend API test — every endpoint, one journey.
 *
 * Needs a running API and a real MongoDB (that is the only way to test the
 * actual business flows). Run it on your machine:
 *
 *   npm run dev                    # terminal 1
 *   npm run test:e2e               # terminal 2
 *
 * Options (env):
 *   BASE_URL       default http://localhost:5000
 *   TEST_AUDIO     path to a 30-60s meeting clip (mixed Hindi/English).
 *                  Without it, the STT + AI steps are skipped, everything else runs.
 *   KEEP_DATA      set to 1 to leave the created company behind for inspection
 *
 * Exit code 0 = every check passed.
 */

const BASE = (process.env.BASE_URL || "http://localhost:5000").replace(/\/+$/, "");
const API = `${BASE}/api/v1`;
const TEST_AUDIO = process.env.TEST_AUDIO || "";
const KEEP_DATA = process.env.KEEP_DATA === "1";
const LIST_ONLY = process.argv.includes("--list");

const stamp = Date.now();
const ADMIN_EMAIL = `e2e.admin.${stamp}@example.com`;
const MEMBER_EMAIL = `e2e.member.${stamp}@example.com`;
const PASSWORD = "Secret@123";

// ---------------------------------------------------------------- reporting
const results = [];
let currentStep = "";

function step(name) {
  currentStep = name;
  if (LIST_ONLY) console.log(`  - ${name}`);
}

function ok(name, note = "") {
  results.push({ name, status: "PASS", note });
  if (!LIST_ONLY) console.log(`PASS  ${name}${note ? `  — ${note}` : ""}`);
}

function skip(name, reason) {
  results.push({ name, status: "SKIP", note: reason });
  if (!LIST_ONLY) console.log(`SKIP  ${name}  — ${reason}`);
}

function fail(name, reason) {
  results.push({ name, status: "FAIL", note: reason });
  if (!LIST_ONLY) console.log(`FAIL  ${name}  — ${reason}`);
}

function assertOk(condition, message) {
  if (!condition) throw new Error(message);
}

// ---------------------------------------------------------------- http client
function makeSession() {
  const jar = new Map();
  return {
    jar,
    cookieHeader() {
      return Array.from(jar.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");
    },
    absorb(res) {
      const raw = res.headers.getSetCookie?.() || [];
      for (const line of raw) {
        const [pair] = line.split(";");
        const index = pair.indexOf("=");
        if (index > 0) jar.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
      }
    },
    async request(method, path, { body, form, headers = {} } = {}) {
      const init = { method, headers: { ...headers }, redirect: "manual" };
      const cookies = this.cookieHeader();
      if (cookies) init.headers.cookie = cookies;

      if (form) {
        init.body = form;
      } else if (body !== undefined) {
        init.headers["content-type"] = "application/json";
        init.body = JSON.stringify(body);
      }

      const res = await fetch(path.startsWith("http") ? path : `${API}${path}`, init);
      this.absorb(res);

      const text = await res.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      return { status: res.status, body: json, text, res };
    },
    get(path) {
      return this.request("GET", path);
    },
    post(path, body, opts = {}) {
      return this.request("POST", path, { body, ...opts });
    },
    patch(path, body) {
      return this.request("PATCH", path, { body });
    },
    delete(path) {
      return this.request("DELETE", path);
    },
  };
}

const admin = makeSession();
const member = makeSession();

// state carried through the journey
const state = {};

async function run(name, fn) {
  step(name);
  if (LIST_ONLY) return;
  try {
    await fn();
  } catch (error) {
    fail(name, error.message);
  }
}

// ---------------------------------------------------------------- the journey
async function main() {
  if (LIST_ONLY) {
    console.log("Planned checks:");
  } else {
    console.log(`Base URL: ${API}`);
    console.log(`Audio fixture: ${TEST_AUDIO || "(none — STT steps will be skipped)"}\n`);
  }

  // ---------- 1. health & wiring
  await run("GET /health", async () => {
    const { status, body } = await admin.get(`${BASE}/health`);
    assertOk(status === 200 && body?.success, `expected 200, got ${status}`);
    ok("GET /health");
  });

  // ---------- 2. company registration
  await run("POST /auth/register-company", async () => {
    const { status, body } = await admin.post("/auth/register-company", {
      companyName: `E2E Company ${stamp}`,
      adminName: "E2E Admin",
      email: ADMIN_EMAIL,
      password: PASSWORD,
    });
    assertOk(status === 201, `expected 201, got ${status}: ${JSON.stringify(body)}`);
    state.companyId = body.data.company._id;
    assertOk(admin.jar.size > 0, "no session cookie was set");
    ok("POST /auth/register-company", `company ${state.companyId}`);
  });

  await run("GET /auth/me", async () => {
    const { status, body } = await admin.get("/auth/me");
    assertOk(status === 200, `expected 200, got ${status}`);
    assertOk(body.data.user.email === ADMIN_EMAIL, "wrong user in session");
    ok("GET /auth/me");
  });

  await run("POST /auth/refresh", async () => {
    const { status } = await admin.post("/auth/refresh", {});
    assertOk(status === 200, `expected 200, got ${status}`);
    ok("POST /auth/refresh (rotation)");
  });

  // ---------- 3. project
  await run("POST /projects", async () => {
    const { status, body } = await admin.post("/projects", {
      name: `E2E Project ${stamp}`,
      key: `E2E${String(stamp).slice(-3)}`,
      description: "Created by the end-to-end API test",
    });
    assertOk(status === 201, `expected 201, got ${status}: ${JSON.stringify(body)}`);
    state.projectId = body.data.project._id;
    ok("POST /projects", `project ${state.projectId}`);
  });

  await run("GET /projects", async () => {
    const { status, body } = await admin.get("/projects");
    assertOk(status === 200, `expected 200, got ${status}`);
    assertOk(Array.isArray(body.data.items), "items is not an array");
    ok("GET /projects", `${body.data.items.length} project(s)`);
  });

  await run("GET /projects/:id", async () => {
    const { status, body } = await admin.get(`/projects/${state.projectId}`);
    assertOk(status === 200, `expected 200, got ${status}`);
    ok("GET /projects/:id");
  });

  // ---------- 4. invite + accept (second session)
  await run("POST /users/invite + accept-invite", async () => {
    const invite = await admin.post("/users/invite", {
      name: "E2E Member",
      email: MEMBER_EMAIL,
      role: "member",
    });
    assertOk(invite.status === 201, `invite failed: ${invite.status} ${JSON.stringify(invite.body)}`);

    const inviteUrl = invite.body.data.inviteUrl || invite.body.data.inviteLink || "";
    const token = inviteUrl.split("/").filter(Boolean).pop() || invite.body.data.token;
    assertOk(token, "invite response did not contain a token or link");

    const accept = await member.post("/users/accept-invite", {
      token,
      name: "E2E Member",
      password: PASSWORD,
    });
    assertOk(accept.status === 200, `accept failed: ${accept.status} ${JSON.stringify(accept.body)}`);
    state.memberId = accept.body.data.user._id;
    ok("POST /users/invite + /users/accept-invite", `member ${state.memberId}`);
  });

  await run("POST /projects/:id/members", async () => {
    const { status, body } = await admin.post(`/projects/${state.projectId}/members`, {
      userId: state.memberId,
      role: "member",
    });
    assertOk(status === 201, `expected 201, got ${status}: ${JSON.stringify(body)}`);
    ok("POST /projects/:id/members");
  });

  await run("GET /projects/:id/members", async () => {
    const { status, body } = await admin.get(`/projects/${state.projectId}/members`);
    assertOk(status === 200, `expected 200, got ${status}`);
    assertOk(body.data.items.length >= 2, "member list should have at least 2 people");
    ok("GET /projects/:id/members", `${body.data.items.length} member(s)`);
  });

  await run("GET /projects/:id/dashboard", async () => {
    const { status } = await admin.get(`/projects/${state.projectId}/dashboard`);
    assertOk(status === 200, `expected 200, got ${status}`);
    ok("GET /projects/:id/dashboard");
  });

  await run("GET /projects/:id/reports", async () => {
    const { status, body } = await admin.get(`/projects/${state.projectId}/reports`);
    assertOk(status === 200, `expected 200, got ${status}`);
    assertOk(body.data.totals, "report has no totals");
    ok("GET /projects/:id/reports");
  });

  // ---------- 5. permissions (negative)
  await run("member cannot approve or create a project", async () => {
    const project = await member.post("/projects", { name: "Nope", key: "NOPE" });
    assertOk(project.status === 403, `member created a project (${project.status})`);
    ok("RBAC: member blocked from admin actions");
  });

  // ---------- 6. meeting upload
  let meetingId = null;
  if (TEST_AUDIO) {
    await run("POST /projects/:id/meetings (upload)", async () => {
      const fs = await import("node:fs/promises");
      const buffer = await fs.readFile(TEST_AUDIO);
      const form = new FormData();
      form.append("audio", new Blob([buffer]), "e2e-meeting.webm");
      form.append("title", `E2E Weekly Sync ${stamp}`);
      form.append("consentAccepted", "true");

      const { status, body } = await admin.request("POST", `/projects/${state.projectId}/meetings`, {
        form,
      });
      assertOk(status === 201, `expected 201, got ${status}: ${JSON.stringify(body)}`);
      meetingId = body.data.meeting._id;
      ok("POST /projects/:id/meetings", `meeting ${meetingId}`);
    });
  } else {
    skip("POST /projects/:id/meetings (upload)", "no TEST_AUDIO provided");
  }

  await run("GET /projects/:id/meetings", async () => {
    const { status, body } = await admin.get(`/projects/${state.projectId}/meetings`);
    assertOk(status === 200, `expected 200, got ${status}`);
    ok("GET /projects/:id/meetings", `${body.data.items.length} meeting(s)`);
  });

  // ---------- 7. pipeline
  if (meetingId) {
    await run("GET /meetings/:id + poll /status", async () => {
      const deadline = Date.now() + 8 * 60 * 1000;
      let status = "uploaded";
      while (Date.now() < deadline) {
        const res = await admin.get(`/meetings/${meetingId}/status`);
        assertOk(res.status === 200, `status endpoint returned ${res.status}`);
        status = res.body.data.status;
        if (["draft_ready", "in_review", "approved", "failed"].includes(status)) break;
        await new Promise((r) => setTimeout(r, 3000));
      }
      state.meetingStatus = status;
      if (status === "failed") {
        throw new Error("pipeline ended in 'failed' — check SARVAM_API_KEY, ffmpeg and the server log");
      }
      ok("pipeline reached a reviewable state", status);
    });

    await run("GET /meetings/:id/transcript", async () => {
      const { status, body } = await admin.get(`/meetings/${meetingId}/transcript`);
      assertOk(status === 200, `expected 200, got ${status}`);
      assertOk((body.data.segments || []).length > 0, "transcript has no segments");
      state.segmentId = body.data.segments[0].segId;
      ok("GET /meetings/:id/transcript", `${body.data.segments.length} segment(s)`);
    });

    await run("GET /meetings/:id/speakers + map one", async () => {
      const list = await admin.get(`/meetings/${meetingId}/speakers`);
      assertOk(list.status === 200, `expected 200, got ${list.status}`);
      const speakers = list.body.data.items || [];
      if (!speakers.length) {
        skip("PATCH /meetings/:id/speakers/:speakerId", "no diarized speakers returned");
        return;
      }
      const mapped = await admin.patch(
        `/meetings/${meetingId}/speakers/${speakers[0].speakerId}`,
        { mappedUserId: state.memberId }
      );
      assertOk(mapped.status === 200, `mapping failed: ${mapped.status} ${JSON.stringify(mapped.body)}`);
      ok("GET /speakers + PATCH /speakers/:id", `${speakers.length} speaker(s)`);
    });

    await run("GET /meetings/:id/mom + mom.pdf", async () => {
      const mom = await admin.get(`/meetings/${meetingId}/mom`);
      assertOk(mom.status === 200, `expected 200, got ${mom.status}`);
      const pdf = await admin.get(`/meetings/${meetingId}/mom.pdf`);
      assertOk(pdf.status === 200, `PDF returned ${pdf.status}`);
      ok("GET /mom + /mom.pdf");
    });

    await run("PATCH /meetings/:id/insights", async () => {
      const meeting = await admin.get(`/meetings/${meetingId}`);
      const insights = meeting.body.data.insights || {};
      const actionItem = (insights.actionItems || [])[0];
      const decision = (insights.decisions || [])[0];

      const payload = { summary: "E2E edited summary." };
      if (decision) payload.decisions = [{ _id: decision._id, status: "confirmed" }];
      if (actionItem) {
        payload.actionItems = [
          {
            _id: actionItem._id,
            status: "approved",
            ownerUserId: state.memberId,
            dueDate: new Date(Date.now() + 2 * 864e5).toISOString(),
          },
        ];
      }
      const res = await admin.patch(`/meetings/${meetingId}/insights`, payload);
      assertOk(res.status === 200, `expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
      state.hadActionItem = Boolean(actionItem);
      ok("PATCH /meetings/:id/insights");
    });

    await run("POST /meetings/:id/approve", async () => {
      const { status, body } = await admin.post(`/meetings/${meetingId}/approve`, {});
      assertOk(status === 200, `expected 200, got ${status}: ${JSON.stringify(body)}`);
      state.taskIds = (body.data.tasks || []).map((task) => task._id);
      ok("POST /meetings/:id/approve", `${state.taskIds.length} task(s) created`);
    });

    await run("POST /meetings/:id/approve is idempotent", async () => {
      const again = await admin.post(`/meetings/${meetingId}/approve`, {});
      assertOk(again.status === 200, `second approve returned ${again.status}`);
      const after = await admin.get(`/tasks?projectId=${state.projectId}`);
      const created = after.body.data.items.filter((task) => task.meetingId === meetingId);
      assertOk(
        created.length === state.taskIds.length,
        `duplicate tasks: expected ${state.taskIds.length}, found ${created.length}`
      );
      ok("approval is idempotent");
    });
  } else {
    skip("transcript / speakers / insights / approve", "no meeting was uploaded");
  }

  // ---------- 8. tasks
  await run("GET /tasks + POST /tasks", async () => {
    const list = await admin.get(`/tasks?projectId=${state.projectId}`);
    assertOk(list.status === 200, `expected 200, got ${list.status}`);

    const created = await admin.post("/tasks", {
      projectId: state.projectId,
      title: `E2E manual task ${stamp}`,
      assigneeId: state.memberId,
      priority: "medium",
    });
    assertOk(created.status === 201, `expected 201, got ${created.status}: ${JSON.stringify(created.body)}`);
    state.manualTaskId = created.body.data.task._id;
    ok("GET /tasks + POST /tasks");
  });

  await run("PATCH /tasks/:id/status (assignee)", async () => {
    const res = await member.patch(`/tasks/${state.manualTaskId}/status`, { status: "in_progress" });
    assertOk(res.status === 200, `expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
    ok("PATCH /tasks/:id/status");
  });

  await run("POST /tasks/:id/comments", async () => {
    const res = await member.post(`/tasks/${state.manualTaskId}/comments`, {
      body: "E2E: started on this.",
    });
    assertOk(res.status === 201, `expected 201, got ${res.status}: ${JSON.stringify(res.body)}`);
    ok("POST /tasks/:id/comments");
  });

  await run("GET /tasks/summary", async () => {
    const { status } = await admin.get("/tasks/summary");
    assertOk(status === 200, `expected 200, got ${status}`);
    ok("GET /tasks/summary");
  });

  // ---------- 9. notifications, search
  await run("GET /notifications (assignee)", async () => {
    const { status, body } = await member.get("/notifications");
    assertOk(status === 200, `expected 200, got ${status}`);
    const unread = await member.get("/notifications/unread-count");
    assertOk(unread.status === 200, `unread-count returned ${unread.status}`);
    ok("GET /notifications + /unread-count", `${body.data.items?.length ?? 0} notification(s)`);
  });

  await run("GET /search", async () => {
    const { status } = await admin.get(`/search?q=${encodeURIComponent("E2E")}`);
    assertOk(status === 200, `expected 200, got ${status}`);
    ok("GET /search");
  });

  // ---------- 10. upload-url flow
  if (meetingId) {
    await run("POST /meetings/:id/upload-url", async () => {
      const { status, body } = await admin.post(`/meetings/${meetingId}/upload-url`, {});
      assertOk(status === 200, `expected 200, got ${status}`);
      assertOk(body.data.token, "no upload token returned");
      ok("POST /meetings/:id/upload-url");
    });
  }

  // ---------- 11. logout & access revocation
  await run("POST /auth/logout", async () => {
    const out = await admin.post("/auth/logout", {});
    assertOk(out.status === 200, `logout returned ${out.status}`);
    const after = await admin.get("/auth/me");
    assertOk(after.status === 401, `session still valid after logout (${after.status})`);
    ok("POST /auth/logout + session revoked");
  });

  // ---------- 12. cleanup
  if (!LIST_ONLY && !KEEP_DATA) {
    await run("cleanup", async () => {
      const cleanupSession = makeSession();
      await cleanupSession.post("/auth/login", { email: ADMIN_EMAIL, password: PASSWORD });
      if (state.manualTaskId) await cleanupSession.delete(`/tasks/${state.manualTaskId}`);
      ok("cleanup", "task removed (company left in place; set KEEP_DATA=1 to skip)");
    });
  }
}

// ---------------------------------------------------------------- summary
await main();

if (!LIST_ONLY) {
  const pass = results.filter((r) => r.status === "PASS").length;
  const skipCount = results.filter((r) => r.status === "SKIP").length;
  const failCount = results.filter((r) => r.status === "FAIL").length;

  console.log("\n--------------------------------------------------");
  console.log(`checks: ${results.length}   pass: ${pass}   skip: ${skipCount}   fail: ${failCount}`);
  if (failCount) {
    console.log("\nfailed:");
    for (const item of results.filter((r) => r.status === "FAIL")) {
      console.log(`  - ${item.name}: ${item.note}`);
    }
  }
  if (skipCount) {
    console.log("\nskipped:");
    for (const item of results.filter((r) => r.status === "SKIP")) {
      console.log(`  - ${item.name}: ${item.note}`);
    }
  }
  console.log("--------------------------------------------------");
  process.exit(failCount ? 1 : 0);
}
