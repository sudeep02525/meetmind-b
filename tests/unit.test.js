import test from "node:test";
import assert from "node:assert/strict";

import { resolveDueDate } from "../src/utils/dateResolver.js";
import {
  normalizeEvidenceId,
  validateSegmentIds,
  segmentsById,
} from "../src/utils/evidence.js";
import { extractEntries, toSegments } from "../src/services/sarvamBatchService.js";
import { labelToName } from "../src/services/speakerService.js";
import {
  MEETING_STATUS_ALIASES,
  MEETING_STATUSES,
  USER_ROLES,
  PROJECT_ROLES,
  isCompanyAdmin,
} from "../src/constants/enums.js";
import { requireProjectRole } from "../src/middleware/auth.js";
import { Project, ProjectMember, Task, Meeting, Insight } from "../src/models/index.js";
import { listProjects } from "../src/services/projectService.js";
import { listTasks } from "../src/services/taskService.js";
import { resolveAuthorizedMeeting, approveMeeting } from "../src/services/meetingService.js";
import notificationService from "../src/services/notificationService.js";
import { app } from "../src/app.js";

// ---------------------------------------------------------------------------
// Date resolution: the model says "Wednesday", the server decides the date.
// ---------------------------------------------------------------------------
test("resolves a weekday to the next occurrence, never today", () => {
  const monday = new Date("2026-12-14T10:00:00.000Z"); // Monday
  const resolved = resolveDueDate("Wednesday", monday);
  assert.ok(resolved instanceof Date);
  assert.equal(resolved.getDay(), 3); // Wednesday
  assert.ok(resolved > monday);
});

test("resolves Hindi relative words", () => {
  const base = new Date("2026-12-14T10:00:00.000Z");
  const kal = resolveDueDate("kal", base);
  assert.ok(kal instanceof Date);
  assert.equal(kal.getDate(), 15);
});

test("returns null instead of guessing", () => {
  const base = new Date("2026-12-14T10:00:00.000Z");
  assert.equal(resolveDueDate(null, base), null);
  assert.equal(resolveDueDate("", base), null);
  assert.equal(resolveDueDate("someday maybe", base), null);
});

// ---------------------------------------------------------------------------
// Evidence: a claim can only point at a segment of the same meeting.
// ---------------------------------------------------------------------------
test("accepts both s12 and meetingId:s12 forms", () => {
  assert.equal(normalizeEvidenceId("s12"), "s12");
  assert.equal(normalizeEvidenceId("65f1c0ffee:s12"), "s12");
  assert.equal(normalizeEvidenceId("  s7  "), "s7");
});

test("drops unknown segment ids and keeps the valid ones", () => {
  const map = segmentsById([{ segId: "s1" }, { segId: "s2" }]);
  const { valid, rejected } = validateSegmentIds(["s1", "s9", "s2"], map);
  assert.deepEqual(valid, ["s1", "s2"]);
  assert.deepEqual(rejected, ["s9"]);
});

test("builds a lookup keyed by segId", () => {
  const map = segmentsById([{ segId: "s1", text: "a" }, { segId: "s2", text: "b" }]);
  assert.equal(map.size, 2);
  assert.equal(map.get("s2").text, "b");
});

// ---------------------------------------------------------------------------
// Batch STT output normalisation.
// ---------------------------------------------------------------------------
test("reads diarized entries from the documented batch shape", () => {
  const payload = {
    diarized_transcript: {
      entries: [
        { transcript: "Login page almost complete hai.", start_time_seconds: 182.0, end_time_seconds: 191.4, speaker_id: "0" },
        { transcript: "Testing kal se start.", start_time_seconds: 191.5, end_time_seconds: 196.0, speaker_id: "1" },
      ],
    },
  };
  const entries = extractEntries(payload);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].speakerId, "0");
});

test("falls back to a flat transcript when segments are missing", () => {
  const entries = extractEntries({ transcript: "hello world" });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].text, "hello world");
});

test("turns entries into segments with stable ids and speaker counts", () => {
  const { segments, speakers } = toSegments([
    { text: "one", startSec: 0, endSec: 2, speakerId: "0" },
    { text: "two", startSec: 2, endSec: 4, speakerId: "0" },
    { text: "three", startSec: 4, endSec: 6, speakerId: "1" },
  ]);

  assert.deepEqual(segments.map((s) => s.segId), ["s0", "s1", "s2"]);
  assert.equal(segments[0].speaker, "SPEAKER_00");
  assert.equal(segments[2].speaker, "SPEAKER_01");
  assert.equal(segments[1].startMs, 2000);

  assert.equal(speakers.length, 2);
  assert.equal(speakers[0].segmentCount, 2);
  assert.equal(speakers[1].speakerId, "spk_2");
});

// ---------------------------------------------------------------------------
// Speaker labels.
// ---------------------------------------------------------------------------
test("labels read like people, not provider codes", () => {
  assert.equal(labelToName("SPEAKER_00"), "Speaker 1");
  assert.equal(labelToName("SPEAKER_03"), "Speaker 4");
  assert.equal(labelToName(undefined), "Speaker");
});

// ---------------------------------------------------------------------------
// Status vocabulary from the project guide.
// ---------------------------------------------------------------------------
test("guide status names map onto the API names", () => {
  assert.equal(MEETING_STATUS_ALIASES.review_required, MEETING_STATUSES.DRAFT_READY);
  assert.equal(MEETING_STATUS_ALIASES.completed, MEETING_STATUSES.APPROVED);
  assert.equal(MEETING_STATUS_ALIASES.transcript_ready, MEETING_STATUSES.ANALYZING);
});

// ---------------------------------------------------------------------------
// Project visibility & access: only company_admin sees all company projects.
// ---------------------------------------------------------------------------
test("isCompanyAdmin is true only for company_admin", () => {
  assert.equal(isCompanyAdmin({ role: USER_ROLES.COMPANY_ADMIN }), true);
  assert.equal(isCompanyAdmin({ role: USER_ROLES.PROJECT_MANAGER }), false);
  assert.equal(isCompanyAdmin({ role: USER_ROLES.MEMBER }), false);
});

test("requireProjectRole blocks unassigned project_manager and respects membership role", async (t) => {
  const projectId = "507f1f77bcf86cd799439011";
  const companyId = "507f1f77bcf86cd799439012";
  const userId = "507f1f77bcf86cd799439013";

  t.mock.method(Project, "findOne", () => ({
    lean: async () => ({ _id: projectId, companyId, name: "NIT" }),
  }));

  // 1. Unassigned project_manager -> 403 PROJECT_ACCESS_DENIED
  t.mock.method(ProjectMember, "findOne", () => ({
    lean: async () => null,
  }));

  let errReceived = null;
  await requireProjectRole()(
    {
      params: { projectId },
      user: { _id: userId, companyId, role: USER_ROLES.PROJECT_MANAGER },
    },
    {},
    (err) => {
      errReceived = err;
    }
  );
  assert.ok(errReceived);
  assert.equal(errReceived.status, 403);
  assert.equal(errReceived.code, "PROJECT_ACCESS_DENIED");

  // 2. Assigned project_manager (even with membership role=member) -> granted manager role on assigned project
  t.mock.method(ProjectMember, "findOne", () => ({
    lean: async () => ({ _id: "m1", projectId, userId, role: PROJECT_ROLES.MEMBER }),
  }));

  const assignedPmReq = {
    params: { projectId },
    user: { _id: userId, companyId, role: USER_ROLES.PROJECT_MANAGER },
  };
  let pmErr = null;
  await requireProjectRole([PROJECT_ROLES.MANAGER])(assignedPmReq, {}, (err) => {
    pmErr = err;
  });
  assert.equal(pmErr, undefined);
  assert.equal(assignedPmReq.projectRole, PROJECT_ROLES.MANAGER);

  // 3. Assigned regular member -> denied for manager-only route, allowed with role=member for read route
  let managerRouteErr = null;
  await requireProjectRole([PROJECT_ROLES.MANAGER])(
    {
      params: { projectId },
      user: { _id: userId, companyId, role: USER_ROLES.MEMBER },
    },
    {},
    (err) => {
      managerRouteErr = err;
    }
  );
  assert.ok(managerRouteErr);
  assert.equal(managerRouteErr.status, 403);

  const memberReq = {
    params: { projectId },
    user: { _id: userId, companyId, role: USER_ROLES.MEMBER },
  };
  let readErr = null;
  await requireProjectRole()(memberReq, {}, (err) => {
    readErr = err;
  });
  assert.equal(readErr, undefined);
  assert.equal(memberReq.projectRole, PROJECT_ROLES.MEMBER);

  // 4. company_admin -> always allowed as manager even without ProjectMember
  t.mock.method(ProjectMember, "findOne", () => ({
    lean: async () => null,
  }));
  const adminReq = {
    params: { projectId },
    user: { _id: userId, companyId, role: USER_ROLES.COMPANY_ADMIN },
  };
  let adminErr = null;
  await requireProjectRole([PROJECT_ROLES.MANAGER])(adminReq, {}, (err) => {
    adminErr = err;
  });
  assert.equal(adminErr, undefined);
  assert.equal(adminReq.projectRole, PROJECT_ROLES.MANAGER);
});

test("listProjects scopes project_manager to assigned memberships only", async (t) => {
  const companyId = "507f1f77bcf86cd799439012";
  const assignedProjectId = "507f1f77bcf86cd799439021";
  const userId = "507f1f77bcf86cd799439013";

  let capturedFilter = null;

  t.mock.method(ProjectMember, "find", (query) => {
    if (query.userId) {
      return {
        select: () => ({
          lean: async () => [{ projectId: assignedProjectId, role: PROJECT_ROLES.MEMBER }],
        }),
      };
    }
    return {
      populate: () => ({
        lean: async () => [],
      }),
    };
  });

  t.mock.method(Project, "find", (filter) => {
    capturedFilter = filter;
    return {
      sort: () => ({
        skip: () => ({
          limit: () => ({
            lean: async () => [
              { _id: assignedProjectId, companyId, name: "Assigned", key: "ASG", status: "active" },
            ],
          }),
        }),
      }),
    };
  });
  t.mock.method(Project, "countDocuments", async () => 1);
  t.mock.method(Task, "aggregate", async () => []);

  const pmResult = await listProjects({
    user: { _id: userId, companyId, role: USER_ROLES.PROJECT_MANAGER },
    query: {},
  });

  assert.deepEqual(capturedFilter._id, { $in: [assignedProjectId] });
  assert.equal(pmResult.items.length, 1);
  assert.equal(pmResult.items[0].myRole, PROJECT_ROLES.MANAGER);

  const memberResult = await listProjects({
    user: { _id: userId, companyId, role: USER_ROLES.MEMBER },
    query: {},
  });
  assert.equal(memberResult.items[0].myRole, PROJECT_ROLES.MEMBER);

  const adminResult = await listProjects({
    user: { _id: userId, companyId, role: USER_ROLES.COMPANY_ADMIN },
    query: {},
  });

  assert.equal(capturedFilter._id, undefined);
  assert.equal(adminResult.items[0].myRole, PROJECT_ROLES.MANAGER);
});

test("resolveAuthorizedMeeting allows assigned project_manager to approve and blocks unassigned", async (t) => {
  const meetingId = "507f1f77bcf86cd799439031";
  const projectId = "507f1f77bcf86cd799439011";
  const companyId = "507f1f77bcf86cd799439012";
  const userId = "507f1f77bcf86cd799439013";

  t.mock.method(Meeting, "findOne", async () => ({
    _id: meetingId,
    projectId,
    companyId,
  }));
  t.mock.method(Project, "findOne", () => ({
    lean: async () => ({ _id: projectId, companyId, name: "WEB" }),
  }));

  // Unassigned project_manager -> blocked
  t.mock.method(ProjectMember, "findOne", () => ({
    lean: async () => null,
  }));
  await assert.rejects(
    () =>
      resolveAuthorizedMeeting({
        meetingId,
        user: { _id: userId, companyId, role: USER_ROLES.PROJECT_MANAGER },
        requiredProjectRoles: [PROJECT_ROLES.MANAGER],
      }),
    (err) => err.status === 403 && err.code === "PROJECT_ACCESS_DENIED"
  );

  // Assigned project_manager -> allowed to approve
  t.mock.method(ProjectMember, "findOne", () => ({
    lean: async () => ({ _id: "m1", projectId, userId, role: PROJECT_ROLES.MEMBER }),
  }));
  const auth = await resolveAuthorizedMeeting({
    meetingId,
    user: { _id: userId, companyId, role: USER_ROLES.PROJECT_MANAGER },
    requiredProjectRoles: [PROJECT_ROLES.MANAGER],
  });
  assert.equal(auth.projectRole, PROJECT_ROLES.MANAGER);
});

test("approveMeeting creates tasks for draft action items that have an owner assigned", async (t) => {
  const meetingId = "507f1f77bcf86cd799439031";
  const projectId = "507f1f77bcf86cd799439011";
  const companyId = "507f1f77bcf86cd799439012";
  const userId = "507f1f77bcf86cd799439013";
  const ownerId = "507f1f77bcf86cd799439014";

  const insightDoc = {
    meetingId,
    version: 1,
    actionItems: [
      {
        _id: "a1",
        title: "Bring laptop cable",
        ownerUserId: ownerId,
        status: "draft",
        priority: "high",
        evidence: [],
      },
      {
        _id: "a2",
        title: "Unassigned item",
        ownerUserId: null,
        status: "draft",
        priority: "medium",
        evidence: [],
      },
      {
        _id: "a3",
        title: "Rejected item",
        ownerUserId: ownerId,
        status: "rejected",
        priority: "low",
        evidence: [],
      },
    ],
    save: async () => insightDoc,
  };

  const meetingDoc = {
    _id: meetingId,
    companyId,
    projectId,
    title: "test78",
    status: MEETING_STATUSES.DRAFT_READY,
    createdBy: userId,
    save: async () => meetingDoc,
  };

  t.mock.method(Insight, "findOne", async () => insightDoc);
  t.mock.method(ProjectMember, "find", () => ({
    populate: () => ({
      lean: async () => [{ userId: { _id: ownerId, name: "Faraz", avatarUrl: "" } }],
    }),
  }));
  t.mock.method(Task, "findOne", () => ({ lean: async () => null }));
  t.mock.method(Project, "findOneAndUpdate", () => ({
    lean: async () => ({ _id: projectId, key: "WEB", taskCounter: 1 }),
  }));
  t.mock.method(Task, "create", async (payload) => ({ _id: "t1", ...payload }));
  t.mock.method(notificationService, "createNotification", async () => ({}));

  const res = await approveMeeting({
    meeting: meetingDoc,
    project: { _id: projectId, name: "Nexcore Alliance", key: "WEB" },
    user: { _id: userId, companyId },
    body: {},
  });

  assert.equal(insightDoc.actionItems[0].status, "approved");
  assert.equal(res.tasks.length, 1);
  assert.equal(res.tasks[0].title, "Bring laptop cable");
  assert.equal(res.tasks[0].assignee.name, "Faraz");
  assert.equal(res.skipped.length, 2);
});

test("listTasks scopes tasks properly for company_admin, project_manager, and member", async (t) => {
  const companyId = "507f1f77bcf86cd799439012";
  const userId = "507f1f77bcf86cd799439013";
  const projA = "507f1f77bcf86cd799439021";
  const projB = "507f1f77bcf86cd799439022";

  let lastFilter = null;
  t.mock.method(Task, "find", (filter) => {
    lastFilter = filter;
    return {
      sort: () => ({
        skip: () => ({
          limit: () => ({
            populate: () => ({
              populate: () => ({
                lean: async () => [],
              }),
            }),
          }),
        }),
      }),
    };
  });
  t.mock.method(Task, "countDocuments", async () => 0);
  t.mock.method(Task, "aggregate", async () => []);

  // 1. company_admin -> all tasks in company
  await listTasks({
    user: { _id: userId, companyId, role: USER_ROLES.COMPANY_ADMIN },
    query: {},
  });
  assert.deepEqual(lastFilter, { companyId });

  // 2. project_manager -> all tasks in their assigned projects (including members under them)
  t.mock.method(ProjectMember, "find", () => ({
    select: () => ({
      lean: async () => [{ projectId: projA, role: PROJECT_ROLES.MEMBER }],
    }),
  }));
  await listTasks({
    user: { _id: userId, companyId, role: USER_ROLES.PROJECT_MANAGER },
    query: {},
  });
  assert.deepEqual(lastFilter.projectId, { $in: [projA] });
  assert.equal(lastFilter.$and, undefined);

  // 3. member (member on projA, manager on projB) with search -> sees projB tasks or own tasks, combined with search
  t.mock.method(ProjectMember, "find", () => ({
    select: () => ({
      lean: async () => [
        { projectId: projA, role: PROJECT_ROLES.MEMBER },
        { projectId: projB, role: PROJECT_ROLES.MANAGER },
      ],
    }),
  }));
  await listTasks({
    user: { _id: userId, companyId, role: USER_ROLES.MEMBER },
    query: { search: "cable" },
  });
  assert.deepEqual(lastFilter.projectId, { $in: [projA, projB] });
  assert.equal(lastFilter.$and.length, 2);
  assert.deepEqual(lastFilter.$and[0], {
    $or: [{ projectId: { $in: [projB] } }, { assigneeId: userId }],
  });
});

test("app serves auth endpoints under both /auth/* and /*", async () => {
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const [rootLogin, prefixedLogin, rootMe, prefixedMe] = await Promise.all([
      fetch(`${baseUrl}/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
      fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
      fetch(`${baseUrl}/me`),
      fetch(`${baseUrl}/auth/me`),
    ]);

    assert.equal(rootLogin.status, 400);
    assert.equal(prefixedLogin.status, 400);
    assert.equal(rootMe.status, 401);
    assert.equal(prefixedMe.status, 401);
  } finally {
    server.close();
  }
});
