# PROJECT_BRAIN.md

> **The single source of truth for MeetMind.**
> Two developers build this in parallel: one frontend (`meetmind-f`), one backend (`meetmind-b`).
> This file is the contract both sides build against. Copy it into the root of **both** repos.

**How to use this file**

1. Read it once, fully, before writing code. It is ~20 minutes.
2. When the code and this file disagree, this file wins. Fix the code, or change this file *and tell the other developer in the same minute*.
3. Coding agents (Cursor, Claude Code, Copilot) should be given this file first, then the side-specific brief: `MeetMind_Frontend_Agent_Brief.pdf` or `MeetMind_Backend_Agent_Brief.pdf`.
4. Section 15 is the change log. Every contract change gets a line there with a date.

**Contents**

1. [The product in one page](#1-the-product-in-one-page)
2. [The one journey everything serves](#2-the-one-journey-everything-serves)
3. [Roles and permissions](#3-roles-and-permissions)
4. [Domain model](#4-domain-model)
5. [Status machines](#5-status-machines)
6. [API contract](#6-api-contract)
7. [The AI pipeline](#7-the-ai-pipeline)
8. [Evidence linking](#8-evidence-linking)
9. [Frontend rules and routes](#9-frontend-rules-and-routes)
10. [Backend rules and structure](#10-backend-rules-and-structure)
11. [Who owns what](#11-who-owns-what)
12. [Build order](#12-build-order)
13. [Definition of done and the demo](#13-definition-of-done-and-the-demo)
14. [Out of scope](#14-out-of-scope)
15. [Change log](#15-change-log)

---

## 1. The product in one page

**MeetMind** is a company meeting assistant. A team records or uploads a project meeting; the system transcribes it (including mixed Hindi / Marathi / English speech), extracts the summary, decisions, open questions and action items, links every claim back to the exact transcript moment, and lets a manager approve the minutes. Approved action items become tasks assigned to project members, with due dates, tracked on a board.

- **Problem:** meetings produce decisions that are forgotten, responsibilities that are misunderstood, and notes that nobody writes. Mixed-language meetings make it worse.
- **Core claim:** a meeting should not end with a transcript. It should end with **decisions, responsible people and trackable next steps**.
- **The differentiator:** every AI claim is **evidence-linked** to the transcript, and **nothing becomes a task without a human approving it**.

**One-line pitch:** *MeetMind turns a recorded meeting into approved minutes and assigned tasks, with every decision traceable to the moment it was said.*

---

## 2. The one journey everything serves

```
Company → Project → Team → Meeting → Transcript → Minutes (MoM) → Approval → Tasks → Progress
```

| Step | What happens | Where |
|---|---|---|
| 0 | A visitor lands on the marketing page and understands the product | `/` |
| 1 | Admin signs up; a company workspace is created | `/register` |
| 2 | Admin creates a project (e.g. Website Development, key `WEB`) | `/projects` |
| 3 | Admin invites employees and adds them to the project, with a project role | `/team`, project → Members |
| 4 | A member creates a meeting in the project and records or uploads audio | `/projects/:id/meetings/new` |
| 5 | Audio is transcribed with Sarvam Saaras (codemix, word timestamps) | backend pipeline |
| 6 | An LLM extracts summary, highlights, decisions, open questions, action items — each with segment ids | backend pipeline |
| 7 | A manager reviews the draft, edits it, checks the evidence, confirms or rejects each item | `/meetings/:id/review` |
| 8 | Approval creates tasks for approved items that have a real owner and a real due date | backend |
| 9 | The assignee gets a notification, opens the task, updates its status | `/tasks` |
| 10 | The project dashboard shows what is done, what is late, and what was decided when | `/projects/:id` |
| 11 | Next meeting: the team can search past decisions and check what was actually completed | `/search` |

**Rule:** if a feature does not move a user along this line, it is not in v1.

---

## 3. Roles and permissions

Two company-level roles, plus a **project-level** role. A Project Manager is not a separate application — it is a permission level on one project. One person can manage project A and be a plain member of project B.

| Role | Scope | Can do |
|---|---|---|
| **Company Admin** | whole company | Everything: create projects, invite employees, assign managers, view all projects, approve any meeting, delete meetings |
| **Project Manager** | one project (`ProjectMember.role = manager`) | Manage that project: add/remove members, create meetings, edit and approve minutes, assign and reassign tasks |
| **Team Member** | one project (`ProjectMember.role = member`) | Create meetings, read approved minutes, view their tasks, change the status of their own tasks |

| Action | Admin | Project Manager | Team Member | Not a member |
|---|---|---|---|---|
| See the project | ✅ | ✅ | ✅ | ❌ (hidden) |
| Create a meeting | ✅ | ✅ | ✅ | ❌ |
| Read transcript / minutes | ✅ | ✅ | ✅ | ❌ |
| Edit the draft minutes | ✅ | ✅ | ❌ | ❌ |
| Approve minutes (creates tasks) | ✅ | ✅ | ❌ | ❌ |
| Create a task | ✅ | ✅ | ✅ (assign to self) | ❌ |
| Change task status | ✅ | ✅ | own tasks only | ❌ |
| Reassign / delete a task | ✅ | ✅ | ❌ | ❌ |
| Add / remove project members | ✅ | ✅ | ❌ | ❌ |
| Invite employees, change company roles | ✅ | ❌ | ❌ | ❌ |

The API enforces this. The UI hides what a role cannot use (never shows a disabled button where the feature does not exist for them).

---

## 4. Domain model

Nine collections. Field names here are the contract — the frontend is already coded against them.

```
Company 1─┬─* User (companyId)                 role: company_admin | member
          ├─* Project (companyId)              status: active | archived
          │      └─* ProjectMember             role: manager | member
          │             └─* Task               assigneeId, dueDate, status
          └─* Meeting (companyId, projectId)
                 ├─1 Transcript               segments[] with segId
                 ├─1 Insight                  summary, decisions[], actionItems[]
                 ├─* Task                     created only on approval
                 └─* Notification             via userId
```

### Company (`company`)

| Field | Type / rules | Notes |
|---|---|---|
| `_id` | ObjectId | primary key |
| `name` | String, required, trim, 2-80 | e.g. ABC Technologies |
| `slug` | String, unique, lowercase | derived from name |
| `logoUrl` | String, default '' | company logo |
| `timezone` | String, default 'Asia/Kolkata' | used to resolve 'Thursday' style dates |
| `createdBy` | ObjectId ref User | the admin who signed up |
| `isActive` | Boolean, default true |  |

### User (`users`)

| Field | Type / rules | Notes |
|---|---|---|
| `_id` | ObjectId | primary key |
| `companyId` | ObjectId ref Company, index | one company per user in v1 |
| `name` | String, required, 2-60 |  |
| `email` | String, required, unique, lowercase | login id |
| `passwordHash` | String, select:false | bcrypt, 10 rounds. Never returned by any API. |
| `role` | String enum company_admin\|member, default member |  |
| `status` | String enum invited\|active\|inactive, default invited |  |
| `avatarUrl` | String, default '' |  |
| `inviteToken` | String, select:false | hashed invite token, cleared after accept |
| `inviteExpiresAt` | Date | 72 hours |
| `lastLoginAt` | Date |  |
| `timestamps` | createdAt, updatedAt |  |

### RefreshToken (`refreshtokens`)

| Field | Type / rules | Notes |
|---|---|---|
| `_id` | ObjectId |  |
| `userId` | ObjectId ref User, index |  |
| `tokenHash` | String, required, index | sha256 of the refresh token, never the raw token |
| `userAgent` | String | for the sessions list (optional) |
| `expiresAt` | Date, required, TTL index |  |
| `revokedAt` | Date, default null | set on logout / rotation |
| `replacedByHash` | String, default null | rotation chain |

### Project (`projects`)

| Field | Type / rules | Notes |
|---|---|---|
| `_id` | ObjectId |  |
| `companyId` | ObjectId ref Company, index |  |
| `name` | String, required, 2-80 |  |
| `key` | String, uppercase, 2-6 chars, unique per company | e.g. WEB, CRM. Used in task codes. |
| `description` | String, max 500, default '' |  |
| `status` | String enum active\|archived, default active |  |
| `createdBy` | ObjectId ref User |  |
| `timestamps` | createdAt, updatedAt |  |

### ProjectMember (`projectmembers`)

| Field | Type / rules | Notes |
|---|---|---|
| `_id` | ObjectId |  |
| `projectId` | ObjectId ref Project, index |  |
| `userId` | ObjectId ref User, index | compound unique index (projectId, userId) |
| `role` | String enum manager\|member, default member |  |
| `addedBy` | ObjectId ref User |  |
| `timestamps` | createdAt, updatedAt |  |

### Meeting (`meetings`)

| Field | Type / rules | Notes |
|---|---|---|
| `_id` | ObjectId |  |
| `companyId` | ObjectId ref Company, index |  |
| `projectId` | ObjectId ref Project, index |  |
| `title` | String, required, 3-120 |  |
| `agenda` | String, max 500, default '' |  |
| `meetingDate` | Date, default now | the real date of the conversation, used for relative dates |
| `durationSec` | Number, default 0 | from ffprobe |
| `status` | String enum (see meeting.status), default uploaded, index |  |
| `stageMessage` | String | human text for the progress UI, e.g. 'Converting speech to text' |
| `progress` | Number 0-100, default 0 | coarse progress for the stepper |
| `audio` | { key, url, mimeType, sizeBytes, originalName } | url is a signed/private URL, never public |
| `languageDetected` | String, e.g. 'hi-IN' | from Sarvam response |
| `sttProvider` | String, default 'sarvam-saaras' |  |
| `transcriptReady` | Boolean, default false |  |
| `insightsReady` | Boolean, default false |  |
| `createdBy` | ObjectId ref User |  |
| `reviewedBy` | ObjectId ref User, null |  |
| `approvedBy` | ObjectId ref User, null |  |
| `approvedAt` | Date, null |  |
| `consentAccepted` | Boolean, required true | recording consent recorded at upload |
| `failureReason` | String, default '' | shown to the user on status failed |
| `timestamps` | createdAt, updatedAt |  |

### Transcript (`transcripts`)

| Field | Type / rules | Notes |
|---|---|---|
| `_id` | ObjectId |  |
| `meetingId` | ObjectId ref Meeting, unique index | one transcript per meeting |
| `companyId` | ObjectId ref Company, index | denormalised for fast scoping |
| `language` | String | detected BCP-47 code |
| `segments` | [{ segId, index, startMs, endMs, speaker, text }] | segId is a short stable string like 's12' used for evidence links |
| `fullText` | String | joined segments, used for search and LLM input |
| `provider` | String | sarvam-rest \| sarvam-batch |
| `raw` | Mixed | raw provider response, for debugging only, never sent to client |
| `timestamps` | createdAt, updatedAt |  |

### Insight (`insights`)

| Field | Type / rules | Notes |
|---|---|---|
| `_id` | ObjectId |  |
| `meetingId` | ObjectId ref Meeting, unique index |  |
| `companyId` | ObjectId ref Company, index |  |
| `version` | Number, default 1 | increments on every save/approve |
| `summary` | String, max 1200 | 3-6 sentences |
| `highlights` | [{ text, evidence: [{ segId, quote }] }] |  |
| `decisions` | [{ _id, text, status, confidence, evidence: [{ segId, quote }] }] |  |
| `openQuestions` | [{ _id, text, status, evidence }] |  |
| `actionItems` | [{ _id, title, description, ownerUserId, ownerNameRaw, dueDate, priority, status, confidence, evidence }] |  |
| `model` | String | which LLM produced it |
| `generatedAt` | Date |  |
| `editedBy` | ObjectId ref User, null |  |
| `editedAt` | Date, null |  |
| `timestamps` | createdAt, updatedAt |  |

### Task (`tasks`)

| Field | Type / rules | Notes |
|---|---|---|
| `_id` | ObjectId |  |
| `code` | String | e.g. WEB-14, generated from project key + counter |
| `companyId` | ObjectId ref Company, index |  |
| `projectId` | ObjectId ref Project, index |  |
| `meetingId` | ObjectId ref Meeting, null | null for manually created tasks |
| `actionItemId` | ObjectId | links back to the insight action item, prevents duplicates |
| `title` | String, required, 3-160 |  |
| `description` | String, max 1000, default '' |  |
| `assigneeId` | ObjectId ref User, index | must be a member of the project |
| `createdBy` | ObjectId ref User |  |
| `dueDate` | Date, null | null when the meeting did not state one |
| `priority` | String enum low\|medium\|high, default medium |  |
| `status` | String enum todo\|in_progress\|blocked\|done, default todo, index |  |
| `evidence` | [{ segId, quote }] | copied from the action item at approval time |
| `completedAt` | Date, null | set when status becomes done |
| `order` | Number, default 0 | position inside its board column |
| `timestamps` | createdAt, updatedAt |  |

### Notification (`notifications`)

| Field | Type / rules | Notes |
|---|---|---|
| `_id` | ObjectId |  |
| `companyId` | ObjectId ref Company, index |  |
| `userId` | ObjectId ref User, index | recipient |
| `type` | String enum notification.type |  |
| `title` | String, max 120 |  |
| `body` | String, max 240 |  |
| `link` | String | frontend route, e.g. /tasks/65f... |
| `readAt` | Date, null |  |
| `timestamps` | createdAt |  |


**Indexes that are not optional**

```
users:          email (unique)
refreshtokens:  tokenHash (unique), expiresAt (TTL)
projects:       (companyId, key) unique
projectmembers: (projectId, userId) unique
transcripts:    meetingId (unique)
insights:       meetingId (unique)
tasks:          (meetingId, actionItemId) unique   <-- makes approval idempotent
```

---

## 5. Status machines

**Meeting**

```
draft → uploaded → transcribing → analyzing → draft_ready → in_review → approved
                        └────────────┴───────────┴──────────→ failed → (reprocess) → transcribing
```

| Status | progress | stageMessage (shown to the user) |
|---|---|---|
| `uploaded` | 10 | Audio received |
| `transcribing` | 25-55 | Converting speech to text |
| `analyzing` | 60-90 | Extracting decisions and action items |
| `draft_ready` | 100 | Draft ready for review |
| `in_review` | 100 | In review |
| `approved` | 100 | Approved |
| `failed` | 100 | failureReason, with a Reprocess action |

**Task:** `todo → in_progress → done` (plus optional `blocked`). Completing sets `completedAt`; reopening clears it.

**Insight items:** every decision, open question and action item starts at `draft`. A human sets `confirmed` / `approved` or `rejected`. There is no code path where the model can set `approved`.

---

## 6. API contract

- **Base URL:** `http://localhost:5000/api/v1` (`/api/v1` is mandatory; `localhost:5000` in development, `/api` behind nginx in production)
- **Auth:** httpOnly cookies (`accessToken` 15m, `refreshToken` 7d) + a readable non-secret `mm_session=1` flag for the Next.js middleware. Never tokens in `localStorage`.
- **All requests from the frontend use `withCredentials: true`.**

**Success envelope**

```json
{ "success": true, "message": "Meetings fetched", "data": { "items": [], "meta": {} } }
```

**Error envelope**

```json
{ "success": false, "message": "Please check the highlighted fields.",
  "code": "VALIDATION_ERROR",
  "details": [ { "field": "title", "message": "Title must be at least 3 characters" } ] }
```

**Error codes**

| Code | HTTP | Meaning |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Body/query failed validation. `details` holds field errors. |
| `UNAUTHENTICATED` | 401 | No access token, or token invalid. |
| `TOKEN_EXPIRED` | 401 | Access token expired. Frontend must call /auth/refresh once, then retry. |
| `FORBIDDEN` | 403 | Logged in but this role cannot do this. |
| `NOT_FOUND` | 404 | Entity missing, or not visible to this user (we return 404, not 403, for other companies' data). |
| `DUPLICATE` | 409 | Email already registered, or project key already used. |
| `INVALID_STATE` | 409 | e.g. approving a meeting that is still transcribing. |
| `PROJECT_ACCESS_DENIED` | 403 | User is not a member of this project. |
| `NOT_PROJECT_MEMBER` | 422 | Trying to assign a task to someone outside the project. |
| `AUDIO_REQUIRED` | 422 | Meeting created without an audio file and without a prior upload. |
| `AUDIO_TOO_LARGE` | 413 | File above MAX_UPLOAD_MB. |
| `TRANSCRIPTION_FAILED` | 502 | Sarvam call failed after retries. Meeting status = failed. |
| `AI_EXTRACTION_FAILED` | 502 | LLM returned unusable JSON after 2 retries. |
| `RATE_LIMITED` | 429 | Too many requests on auth or AI endpoints. |
| `INTERNAL_ERROR` | 500 | Unhandled. Never leak stack traces to the client. |

**Enumerations**

| Field | Values |
|---|---|
| `user.role` | company_admin \| member |
| `projectMember.role` | manager \| member |
| `user.status` | invited \| active \| inactive |
| `project.status` | active \| archived |
| `meeting.status` | draft \| uploaded \| transcribing \| analyzing \| draft_ready \| in_review \| approved \| failed |
| `decision.status` | draft \| confirmed \| rejected |
| `actionItem.status` | draft \| approved \| rejected |
| `task.status` | todo \| in_progress \| blocked \| done |
| `task.priority` | low \| medium \| high |
| `notification.type` | task_assigned \| task_status_changed \| meeting_ready_for_review \| meeting_approved \| due_soon \| invite_accepted |

**Conventions:** ids are strings; dates are ISO-8601 UTC (client renders IST); lists paginate with `?page=&limit=` and return `meta: { page, limit, total, totalPages }`; an empty list is `200` with `items: []`; another company's object is `404`, not `403`.

### 6.1 Every endpoint

| # | Method | Path | Who | What it does |
|---|---|---|---|---|
| 1 | `POST` | `/auth/register-company` | public | Creates a company + the first company_admin. Sets auth cookies. Only way to create a company. |
| 2 | `POST` | `/auth/login` | public | Email + password login. Returns the session payload and sets access + refresh cookies. |
| 3 | `POST` | `/auth/refresh` | refresh cookie | Issues a new 15-minute access token from the httpOnly refresh cookie. Rotates the refresh token. Returns TOKEN_EXPIRED-safe 401 if the cookie is missing or revoked. |
| 4 | `POST` | `/auth/logout` | auth | Revokes the current refresh token and clears both cookies. |
| 5 | `GET` | `/auth/me` | auth | Boots the frontend: current user, company and the project memberships used for permission checks. |
| 6 | `GET` | `/users` | company_admin | Team list with search + pagination. Used by the Team screen and by assignee pickers. |
| 7 | `POST` | `/users/invite` | company_admin | Creates an invited user and returns the invite link. In development, log the link to the console instead of sending email. |
| 8 | `POST` | `/users/accept-invite` | public | Sets the password for an invited user and activates the account. |
| 9 | `PATCH` | `/users/:userId` | company_admin | Change role or activate/deactivate an employee. |
| 10 | `DELETE` | `/users/:userId` | company_admin | Soft-deactivates a user. Never hard-delete a user who owns tasks or meetings. |
| 11 | `GET` | `/users/me` | auth | Own profile. |
| 12 | `PATCH` | `/users/me` | auth | Update own name / avatar / password. |
| 13 | `GET` | `/companies/me` | auth | Company profile and settings. |
| 14 | `PATCH` | `/companies/me` | company_admin | Rename the company, change logo or timezone. |
| 15 | `GET` | `/companies/me/dashboard` | company_admin | Admin home: totals, task health, recent meetings across all projects. |
| 16 | `GET` | `/projects` | auth | Admin sees every company project; a member sees only projects they belong to. Supports ?status=&search=&page=&limit= |
| 17 | `POST` | `/projects` | company_admin | Create a project. Key must be unique per company and is used in task codes. |
| 18 | `GET` | `/projects/:projectId` | project member | Project header data: details, myRole, counts used by the project page. |
| 19 | `PATCH` | `/projects/:projectId` | admin or project manager | Rename, edit description, archive/unarchive. |
| 20 | `DELETE` | `/projects/:projectId` | company_admin | Archives the project. Refuse if it still has meetings, and say so in the message. |
| 21 | `GET` | `/projects/:projectId/members` | project member | Member list with project role, used by the members table and the assignee picker. |
| 22 | `POST` | `/projects/:projectId/members` | admin or project manager | Add an existing company employee to the project, optionally as manager. |
| 23 | `PATCH` | `/projects/:projectId/members/:userId` | admin or project manager | Promote or demote a member (manager / member). |
| 24 | `DELETE` | `/projects/:projectId/members/:userId` | admin or project manager | Remove from project. Reassign their open tasks first, or refuse with a clear message. |
| 25 | `GET` | `/projects/:projectId/dashboard` | project member | Project home numbers: task health, recent meetings, latest decisions. |
| 26 | `POST` | `/projects/:projectId/meetings` | project member | Creates a meeting and starts the pipeline. multipart/form-data: audio (file, required unless a recording was uploaded earlier), title, agenda, meetingDate, languageHint (optional BCP-47), consentAccepted=true. Accepts webm, wav, mp3, m4a, ogg, flac, mp4 up to MAX_UPLOAD_MB. |
| 27 | `GET` | `/projects/:projectId/meetings` | project member | Meeting history for one project. ?status=&page=&limit= |
| 28 | `GET` | `/meetings/:meetingId` | project member | Meeting header + insight summary. No transcript here (that is a separate, heavier call). |
| 29 | `GET` | `/meetings/:meetingId/status` | project member | Tiny polling endpoint for the processing stepper. Frontend polls every 3s while status is transcribing or analyzing. |
| 30 | `GET` | `/meetings/:meetingId/transcript` | project member | Full transcript with segments. Each segment has a stable segId used by evidence links. |
| 31 | `GET` | `/meetings/:meetingId/audio` | project member | Streams the recording, or 302-redirects to a signed private URL. Range requests supported so the browser can seek. |
| 32 | `GET` | `/meetings/:meetingId/mom` | project member | The Minutes of Meeting as one composed document (summary, highlights, decisions, open questions, action items with owners and due dates, attendees, meeting meta). |
| 33 | `PATCH` | `/meetings/:meetingId/insights` | admin or project manager | Saves human edits to the draft MoM before approval: summary, highlights, decisions (confirm/reject), open questions, action items (title, owner, due date, approve/reject). Only allowed while status is draft_ready or in_review. |
| 34 | `POST` | `/meetings/:meetingId/approve` | admin or project manager | Approves the MoM. For every approved action item with a valid owner it creates a Task, sends notifications, sets meeting.status=approved. Idempotent: calling twice does not duplicate tasks. |
| 35 | `POST` | `/meetings/:meetingId/reprocess` | admin or project manager | Re-runs transcription + analysis. Keeps the existing insights in version history. Use for demo recovery. |
| 36 | `PATCH` | `/meetings/:meetingId` | admin or project manager | Fix the title, agenda or meeting date after upload. |
| 37 | `DELETE` | `/meetings/:meetingId` | company_admin | Deletes a meeting, its transcript, insights and audio. Tasks created from it stay (they are real work), but lose their evidence link. |
| 38 | `GET` | `/meetings/:meetingId/mom.pdf` | project member | Server-rendered MoM PDF (Phase 5, nice to have). Same content as /mom. |
| 39 | `GET` | `/tasks` | auth | Task list with filters: ?projectId=&assigneeId=me\|<id>&status=&priority=&overdue=true&search=&page=&limit=&sort=dueDate |
| 40 | `POST` | `/tasks` | project member | Manually creates a task (no meeting needed). Assignee must be a project member. |
| 41 | `GET` | `/tasks/:taskId` | project member | Task detail with evidence, meeting link and activity. |
| 42 | `PATCH` | `/tasks/:taskId` | manager or assignee | Assignee may change status only. Manager/admin may change anything (title, assignee, dueDate, priority, status). |
| 43 | `PATCH` | `/tasks/:taskId/status` | assignee or manager | Dedicated status endpoint so the board can move a card with one call. |
| 44 | `DELETE` | `/tasks/:taskId` | admin or project manager | Deletes a task. Meetings keep their history. |
| 45 | `GET` | `/tasks/summary` | auth | Counts for the sidebar badges and dashboard cards. |
| 46 | `GET` | `/notifications` | auth | Latest notifications for the current user. ?unread=true&page= |
| 47 | `GET` | `/notifications/unread-count` | auth | Polled by the bell every 30s. |
| 48 | `PATCH` | `/notifications/:notificationId/read` | auth | Mark one as read. |
| 49 | `PATCH` | `/notifications/read-all` | auth | Mark everything as read. |
| 50 | `GET` | `/search` | auth | Project memory search across approved meetings, decisions and tasks. ?q=&projectId= |

### 6.2 Grouped reference

### Auth

| Method | Path | Who | What it does |
|---|---|---|---|
| `POST` | `/auth/register-company` | public | Creates a company + the first company_admin. Sets auth cookies. Only way to create a company. |
| `POST` | `/auth/login` | public | Email + password login. Returns the session payload and sets access + refresh cookies. |
| `POST` | `/auth/refresh` | refresh cookie | Issues a new 15-minute access token from the httpOnly refresh cookie. Rotates the refresh token. Returns TOKEN_EXPIRED-safe 401 if the cookie is missing or revoked. |
| `POST` | `/auth/logout` | auth | Revokes the current refresh token and clears both cookies. |
| `GET` | `/auth/me` | auth | Boots the frontend: current user, company and the project memberships used for permission checks. |

### Users & Team

| Method | Path | Who | What it does |
|---|---|---|---|
| `GET` | `/users` | company_admin | Team list with search + pagination. Used by the Team screen and by assignee pickers. |
| `POST` | `/users/invite` | company_admin | Creates an invited user and returns the invite link. In development, log the link to the console instead of sending email. |
| `POST` | `/users/accept-invite` | public | Sets the password for an invited user and activates the account. |
| `PATCH` | `/users/:userId` | company_admin | Change role or activate/deactivate an employee. |
| `DELETE` | `/users/:userId` | company_admin | Soft-deactivates a user. Never hard-delete a user who owns tasks or meetings. |
| `GET` | `/users/me` | auth | Own profile. |
| `PATCH` | `/users/me` | auth | Update own name / avatar / password. |

### Company

| Method | Path | Who | What it does |
|---|---|---|---|
| `GET` | `/companies/me` | auth | Company profile and settings. |
| `PATCH` | `/companies/me` | company_admin | Rename the company, change logo or timezone. |
| `GET` | `/companies/me/dashboard` | company_admin | Admin home: totals, task health, recent meetings across all projects. |

### Projects

| Method | Path | Who | What it does |
|---|---|---|---|
| `GET` | `/projects` | auth | Admin sees every company project; a member sees only projects they belong to. Supports ?status=&search=&page=&limit= |
| `POST` | `/projects` | company_admin | Create a project. Key must be unique per company and is used in task codes. |
| `GET` | `/projects/:projectId` | project member | Project header data: details, myRole, counts used by the project page. |
| `PATCH` | `/projects/:projectId` | admin or project manager | Rename, edit description, archive/unarchive. |
| `DELETE` | `/projects/:projectId` | company_admin | Archives the project. Refuse if it still has meetings, and say so in the message. |
| `GET` | `/projects/:projectId/members` | project member | Member list with project role, used by the members table and the assignee picker. |
| `POST` | `/projects/:projectId/members` | admin or project manager | Add an existing company employee to the project, optionally as manager. |
| `PATCH` | `/projects/:projectId/members/:userId` | admin or project manager | Promote or demote a member (manager / member). |
| `DELETE` | `/projects/:projectId/members/:userId` | admin or project manager | Remove from project. Reassign their open tasks first, or refuse with a clear message. |
| `GET` | `/projects/:projectId/dashboard` | project member | Project home numbers: task health, recent meetings, latest decisions. |

### Meetings

| Method | Path | Who | What it does |
|---|---|---|---|
| `POST` | `/projects/:projectId/meetings` | project member | Creates a meeting and starts the pipeline. multipart/form-data: audio (file, required unless a recording was uploaded earlier), title, agenda, meetingDate, languageHint (optional BCP-47), consentAccepted=true. Accepts webm, wav, mp3, m4a, ogg, flac, mp4 up to MAX_UPLOAD_MB. |
| `GET` | `/projects/:projectId/meetings` | project member | Meeting history for one project. ?status=&page=&limit= |
| `GET` | `/meetings/:meetingId` | project member | Meeting header + insight summary. No transcript here (that is a separate, heavier call). |
| `GET` | `/meetings/:meetingId/status` | project member | Tiny polling endpoint for the processing stepper. Frontend polls every 3s while status is transcribing or analyzing. |
| `GET` | `/meetings/:meetingId/transcript` | project member | Full transcript with segments. Each segment has a stable segId used by evidence links. |
| `GET` | `/meetings/:meetingId/audio` | project member | Streams the recording, or 302-redirects to a signed private URL. Range requests supported so the browser can seek. |
| `GET` | `/meetings/:meetingId/mom` | project member | The Minutes of Meeting as one composed document (summary, highlights, decisions, open questions, action items with owners and due dates, attendees, meeting meta). |
| `PATCH` | `/meetings/:meetingId/insights` | admin or project manager | Saves human edits to the draft MoM before approval: summary, highlights, decisions (confirm/reject), open questions, action items (title, owner, due date, approve/reject). Only allowed while status is draft_ready or in_review. |
| `POST` | `/meetings/:meetingId/approve` | admin or project manager | Approves the MoM. For every approved action item with a valid owner it creates a Task, sends notifications, sets meeting.status=approved. Idempotent: calling twice does not duplicate tasks. |
| `POST` | `/meetings/:meetingId/reprocess` | admin or project manager | Re-runs transcription + analysis. Keeps the existing insights in version history. Use for demo recovery. |
| `PATCH` | `/meetings/:meetingId` | admin or project manager | Fix the title, agenda or meeting date after upload. |
| `DELETE` | `/meetings/:meetingId` | company_admin | Deletes a meeting, its transcript, insights and audio. Tasks created from it stay (they are real work), but lose their evidence link. |
| `GET` | `/meetings/:meetingId/mom.pdf` | project member | Server-rendered MoM PDF (Phase 5, nice to have). Same content as /mom. |

### Tasks

| Method | Path | Who | What it does |
|---|---|---|---|
| `GET` | `/tasks` | auth | Task list with filters: ?projectId=&assigneeId=me\|<id>&status=&priority=&overdue=true&search=&page=&limit=&sort=dueDate |
| `POST` | `/tasks` | project member | Manually creates a task (no meeting needed). Assignee must be a project member. |
| `GET` | `/tasks/:taskId` | project member | Task detail with evidence, meeting link and activity. |
| `PATCH` | `/tasks/:taskId` | manager or assignee | Assignee may change status only. Manager/admin may change anything (title, assignee, dueDate, priority, status). |
| `PATCH` | `/tasks/:taskId/status` | assignee or manager | Dedicated status endpoint so the board can move a card with one call. |
| `DELETE` | `/tasks/:taskId` | admin or project manager | Deletes a task. Meetings keep their history. |
| `GET` | `/tasks/summary` | auth | Counts for the sidebar badges and dashboard cards. |

### Notifications

| Method | Path | Who | What it does |
|---|---|---|---|
| `GET` | `/notifications` | auth | Latest notifications for the current user. ?unread=true&page= |
| `GET` | `/notifications/unread-count` | auth | Polled by the bell every 30s. |
| `PATCH` | `/notifications/:notificationId/read` | auth | Mark one as read. |
| `PATCH` | `/notifications/read-all` | auth | Mark everything as read. |

### Search

| Method | Path | Who | What it does |
|---|---|---|---|
| `GET` | `/search` | auth | Project memory search across approved meetings, decisions and tasks. ?q=&projectId= |


### 6.3 The four payloads that matter most

**A transcript segment** (the join key for all evidence):

```json
{ "segId": "s12", "index": 12, "startMs": 182000, "endMs": 191400,
  "speaker": "SPEAKER_00",
  "text": "Login page almost complete hai, Riya Wednesday tak finish karegi." }
```

**An insight** (what the LLM produces, always as a draft):

```json
{
  "summary": "Team reviewed login progress, testing and the launch date.",
  "highlights": [ { "text": "Login page is nearly complete", "evidence": [ { "segId": "s12", "quote": "Login page almost complete hai" } ] } ],
  "decisions": [ { "_id": "d1", "text": "Riya completes the login page by Wednesday",
                   "status": "draft", "confidence": 0.82,
                   "evidence": [ { "segId": "s12", "quote": "Riya Wednesday tak finish karegi" } ] } ],
  "openQuestions": [ { "_id": "q1", "text": "Is the Friday launch confirmed?",
                       "status": "draft", "evidence": [ { "segId": "s14", "quote": "Friday launch confirm nahi hai" } ] } ],
  "actionItems": [ { "_id": "a1", "title": "Complete the login page", "description": "",
                     "ownerUserId": "u2", "ownerNameRaw": "Riya",
                     "dueDate": "2026-12-10T18:00:00.000Z", "priority": "high",
                     "status": "draft", "confidence": 0.8,
                     "evidence": [ { "segId": "s12", "quote": "Riya Wednesday tak finish karegi" } ] } ]
}
```

**An approved meeting's response** — always says what happened, including what was skipped:

```json
{ "meeting": { "_id": "m1", "status": "approved" },
  "tasks": [ { "_id": "t1", "code": "WEB-14", "title": "Complete the login page",
               "assignee": { "name": "Riya" } } ],
  "skipped": [ { "_id": "a2", "reason": "No owner assigned" } ] }
```

**A task** (what the board renders):

```json
{ "_id": "t1", "code": "WEB-14", "title": "Complete the login page",
  "status": "in_progress", "priority": "high",
  "dueDate": "2026-12-10T18:00:00.000Z",
  "assignee": { "_id": "u2", "name": "Riya", "avatarUrl": "" },
  "project": { "_id": "p1", "name": "Website Development", "key": "WEB" },
  "meetingId": "m1",
  "evidence": [ { "segId": "s12", "quote": "Riya Wednesday tak finish karegi" } ] }
```

---

## 7. The AI pipeline

```
audio ──▶ ffmpeg (16kHz mono, ≤25s chunks) ──▶ Sarvam Saaras (codemix, word timestamps)
      ──▶ segments[] (segId, startMs, endMs, speaker, text)
      ──▶ LLM (json_schema) ──▶ normalise: verify segIds, resolve owners, resolve dates
      ──▶ Insight (everything status: draft) ──▶ human review ──▶ approval ──▶ Task[]
```

### 7.1 Speech-to-text (Sarvam)

| Fact | Value |
|---|---|
| Endpoint | `POST https://api.sarvam.ai/speech-to-text` (multipart, header `api-subscription-key`) |
| Model | `saaras:v4` — the current model. Saarika v2.5 and `sarvam-m` are deprecated; do not copy old examples |
| Mode | `codemix` (handles Hindi/Marathi/English inside one sentence). Alternatives: `transcribe`, `verbatim`, `translit`, `translate` |
| REST limit | **30 seconds per request** — longer audio must be chunked or sent to the Batch API |
| Timestamps | `timestamp_granularity=word` returns `words: [{text, start, end}]` (saaras:v4 only) |
| Diarization | **Batch API only** (`with_diarization=true`, `num_speakers` 1-20) |
| Batch capability | up to 2 hours of audio, 20 files per job, diarized output in `diarized_transcript.entries[]` |
| Keyterms | `keyterms: [...]` biases recognition toward member names and project vocabulary |

**Default strategy:** chunk with ffmpeg, call REST per chunk, offset the word timings, build segments (break on an 800ms pause or 28 words). Fast, debuggable, no diarization. **Upgrade path:** Batch API with diarization if speaker labels are needed. Both must return the *same* `segments[]` shape.

### 7.2 Extraction (LLM)

| Fact | Value |
|---|---|
| Endpoint | `POST https://api.sarvam.ai/v1/chat/completions` |
| Model | `sarvam-105b` (128K context). `sarvam-m` is rejected by the API now |
| Output | `response_format: { type: "json_schema", json_schema: ... }`, then validate with zod |
| Sampling | `temperature: 0.2`, `reasoning_effort: "low"` for latency |
| Retries | one retry with the validation error appended; then `AI_EXTRACTION_FAILED` |

**Non-negotiable extraction rules** (also in the prompt):

1. Only information present in the transcript. No added context.
2. Every decision / question / action item cites at least one real `segId`. Unknown ids are dropped server-side.
3. "We may launch Friday" is an **open question**, not a decision. "Riya will finish by Wednesday" is a decision **and** an action item.
4. An owner may only be a named person; the server resolves the name to a project member, or leaves it `null`.
5. A due date may only come from what was said; the server resolves "Wednesday" / "kal" / "10 December" against the meeting date in `Asia/Kolkata`, or leaves it `null`.
6. Everything is saved as `draft`. Only a human can approve.

### 7.3 Approval

Approval (`POST /meetings/:id/approve`) creates a task for every action item that is `approved` **and** has an owner who is a project member **and** has not already produced a task. The unique index on `(meetingId, actionItemId)` guarantees idempotency. Everything else comes back in `skipped[]` with a reason the UI displays.

---

## 8. Evidence linking

- `Transcript.segments[].segId` is a short stable string: `s0`, `s1`, `s12`. It is the **only** join key. Never match on text; never match on array index.
- An evidence reference is `{ segId, quote, startMs, speaker }`. The backend derives `quote` from the stored segment (never trusts the model's quote), and drops references to segments that do not exist.
- The frontend turns a click into: switch to the Transcript tab → scroll the segment into view → highlight for ~2 seconds → seek the audio player to `startMs`.
- Items with no evidence show "No transcript link" (muted). **Never fabricate a highlight.**

---

## 9. Frontend rules and routes

**Stack (fixed by `AGENTS.md`):** Next.js App Router, React, **JavaScript only (no TypeScript)**, Tailwind CSS, Axios, React Hook Form + Yup, TanStack Query, Zustand, lucide-react. No UI kit.

**Non-negotiables**

- One axios instance (`services/axiosInstance.js`) with `withCredentials: true` and a single-shot refresh interceptor on 401.
- Server data only through TanStack Query; global UI state only through Zustand. No `fetch()`, no Redux.
- All colours from tokens: primary `#4F46E5`, evidence `#0D9488`, warning `#D97706`, danger `#DC2626`.
- Every list has loading (skeleton), empty and error states.
- Components under 300 lines, one responsibility.
- Two route groups, two layouts, one app: `app/(marketing)/` (public landing page, no sidebar, static), `app/(auth)/` (centered card), `app/(app)/` (AppShell with sidebar + auth guard). The landing page is static content with no API calls.

**Routes**

| Route | Who | Purpose |
|---|---|---|
| `/` | public | Marketing landing page: what the product does, how it works, CTA to register. Redirects to `/dashboard` when `mm_session=1` |
| `/login`, `/register`, `/invite/[token]` | public | Auth and invites |
| `/dashboard` | any | What needs me today |
| `/projects` | any | Projects I can see |
| `/projects/[projectId]` | member | Project home + latest decisions |
| `/projects/[projectId]/meetings` | member | Meeting history |
| `/projects/[projectId]/meetings/new` | member | Record or upload |
| `/meetings/[meetingId]` | member | Transcript + minutes + evidence |
| `/meetings/[meetingId]/review` | manager/admin | Edit, approve, create tasks |
| `/projects/[projectId]/tasks` | member | Task board |
| `/tasks` | any | My tasks |
| `/projects/[projectId]/members` | member | Members (edit for managers) |
| `/team`, `/settings` | admin | Company management |
| `/notifications` | any | Notifications |

Full detail: `MeetMind_Frontend_Agent_Brief.pdf`.

---

## 10. Backend rules and structure

**Stack (fixed by `AGENTS.md`):** Node.js + Express, MongoDB + Mongoose, JWT (access 15m + refresh 7d in httpOnly cookies), bcrypt, Docker + Docker Compose + nginx. JavaScript only.

**Non-negotiables**

- `route → validate (zod) → controller (thin) → service (logic) → model`.
- Every query is scoped by `companyId`; project routes pass `requireProjectRole`.
- Response envelope exactly as in Section 6; one error middleware; no stack traces to clients.
- Secrets only in `.env`; never log the Sarvam key, transcripts or tokens.
- `ffmpeg` must exist in the runtime image (`apk add --no-cache ffmpeg`).

**Folders:** `src/{config,db,models,routes,controllers,services,middleware,validators,utils,constants}`

Full detail: `MeetMind_Backend_Agent_Brief.pdf`.

---

## 11. Who owns what

| Area | Owner | Notes |
|---|---|---|
| `meetmind-f` (all UI) | Frontend dev | Never calls Sarvam or the LLM directly |
| Auth endpoints + cookies | Backend | Frontend needs `/auth/register-company`, `/login`, `/refresh`, `/logout`, `/me`, and the `mm_session` flag cookie |
| Projects, members, users, invites | Backend | Frontend needs list + detail shapes early |
| Meeting upload + status | Backend | Frontend needs `POST /projects/:id/meetings` and `GET /meetings/:id/status` by hour 12 |
| Transcript + insights | Backend | The frontend's two biggest screens depend on these |
| Approval → tasks | Backend | Frontend renders `tasks[]` and `skipped[]` from the response |
| Search | Backend | Small; nice-to-have for the demo |
| Seed data (`npm run seed:demo`) | Backend | Also used by the frontend for screenshots and empty-state checks |
| Design tokens and components | Frontend | Backend never needs to know |
| Docker / nginx | Backend | Frontend only needs `NEXT_PUBLIC_API_URL` |

**The one shared artefact is Section 6.** Nothing else should be negotiated at 2 a.m.

---

## 12. Build order

| Hours | Backend | Frontend |
|---|---|---|
| 0-2 | Skeleton, error handler, DB, health, seed | Scaffold, Tailwind tokens, axios instance, AppShell |
| 2-5 | Auth + RBAC + cookies | Login, register, session hydration, guards |
| 5-9 | Projects, members, users, invites, dashboards | Projects, project home, members, team |
| 9-12 | Upload, ffprobe, meetings CRUD, status, audio stream | Meeting list, recorder + upload form |
| 12-17 | Chunking + Sarvam + segments + transcript persistence | Workspace shell, stepper, transcript tab, audio player |
| 17-22 | LLM extraction + normalisation + insights | Minutes tab, evidence chips, evidence panel, jump-to-segment |
| 22-26 | PATCH insights, approve → tasks, notifications | Review screen, autosave, approve dialog, result panel |
| 26-30 | Tasks CRUD, status, filters, counts | Task board, drawer, my tasks, optimistic status |
| 30-34 | Search, aggregates, task codes, seed:demo | Dashboard numbers, notifications, polish, empty states |
| 34-42 | Docker + nginx + smoke script | Responsive pass, error states, lint/build clean |
| 42-48 | Freeze. Rehearse. Fix only what breaks the script. | Freeze. Rehearse. Fix only what breaks the script. |

---

## 13. Definition of done and the demo

**A feature is done when:** it uses real data, it has loading/empty/error states, permissions are enforced on both sides, it works at 1366×768 and 390px, every action gives feedback within 300ms, and lint/build are clean.

**The four-minute demo**

1. Sign in as admin (ABC Technologies). Dashboard: 1 project, 5 people, open tasks.
2. Open **Website Development** → point at **Latest decisions** with evidence links.
3. **New meeting** → record 40 seconds of Hinglish: *"Login page almost complete hai, Riya Wednesday tak finish karegi. Uske baad Aman testing start karega. Friday launch confirm nahi hai."* → tick consent → create.
4. Watch the stepper: Transcribing → Analysing → Needs review, live.
5. **Minutes** → click a decision's evidence chip → transcript jumps to 0:12, highlights, audio plays. *"No AI claim without its source."*
6. **Review** → reject the Friday-launch item (never decided), set Aman as owner of testing, approve → "2 tasks created".
7. **Tasks** → the new cards with owners and due dates; move one to In progress.
8. Sign in as the assignee in a second tab → notification, task, move to Done.
9. Back as admin → dashboard shows the task done and the meeting approved. *"Meeting → decision → task → done, all traceable."*

Always have the seeded meeting and a local audio file ready in case the network or quota fails.

---

## 14. Out of scope

Not in v1, and not to be started even if there is time left:

- Joining Zoom / Meet / Teams automatically, calendar sync.
- Billing, subscriptions, multiple companies per user.
- Email or SMS sending (invite links are copied by the admin; notifications are in-app only).
- Live transcription during the meeting (record first, then process).
- Jira / Trello / Slack integration.
- Analytics across months; charts beyond simple counts.
- Native mobile app.
- Drag-and-drop task reordering (status change via a select is enough).

---

## 15. Change log

| Date | Change | By |
|---|---|---|
| 2026-12-08 | v1.0 — initial contract, both briefs generated from it | Team |

**How to change the contract:** edit this file, add a row above, then message the other developer with the endpoint and the new shape. Update the affected brief. Never change a response shape silently.
