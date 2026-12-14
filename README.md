# MeetMind — Backend API

Meeting intelligence for multilingual company meetings: audio in, evidence-linked
Minutes of Meeting out, approved action items become assigned project tasks.

**Stack:** Node.js 20 + Express 5, MongoDB + Mongoose, JWT (access + refresh in
httpOnly cookies), zod validation, Sarvam Saaras v4 for speech, an LLM for
extraction, PDFKit for the MoM PDF.

> Docker is not used in this project. Everything below runs directly on the machine.

---

## 1. Prerequisites

| Requirement | Why | Install |
|---|---|---|
| Node.js 20+ | runtime | https://nodejs.org |
| MongoDB 6+ (local or Atlas) | database | `brew install mongodb-community` / Atlas free tier |
| **ffmpeg + ffprobe** | audio duration + 25-second chunking | macOS: `brew install ffmpeg` · Ubuntu: `sudo apt install ffmpeg` |
| Sarvam API key | speech-to-text + LLM | https://dashboard.sarvam.ai |

`ffmpeg -version` must print a version before you start the server, otherwise
transcription fails with "audio could not be decoded".

---

## 2. Setup

```bash
git clone https://github.com/sudeep02525/meetmind-b.git
cd meetmind-b
npm install

cp .env.example .env
# edit .env: MONGODB_URI, JWT secrets, SARVAM_API_KEY

npm run dev          # nodemon on http://localhost:5000
curl localhost:5000/health
```

Seed a demo workspace (company + 4 users + one project + one processed meeting):

```bash
npm run seed:demo
# every seeded user's password: Secret@123
```

Run the end-to-end smoke check against a running server:

```bash
npm run smoke
```

---

## 3. Environment

| Variable | Default | Notes |
|---|---|---|
| `PORT` | 5000 | API port |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/meetmind` | local or Atlas |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | dev fallback | **must** be set in production |
| `JWT_ACCESS_TTL` | `15m` | access token lifetime |
| `JWT_REFRESH_TTL_DAYS` | `7` | refresh token lifetime |
| `FRONTEND_URL` / `CORS_ORIGINS` | `http://localhost:3000` | comma-separated list allowed |
| `COOKIE_SECURE` | `false` | `true` behind HTTPS |
| `UPLOAD_DIR` | `uploads` | private audio directory |
| `MAX_UPLOAD_MB` | 100 | multer limit |
| `SARVAM_API_KEY` | — | server-side only, never in a client |
| `SARVAM_STT_MODEL` | `saaras:v4` | current model; older ones are deprecated |
| `SARVAM_STT_STRATEGY` | `batch` | `batch` = diarization, `chunked` = REST fallback |
| `SARVAM_STT_MODE` | `codemix` | handles Hindi/Marathi/English in one sentence |
| `SARVAM_NUM_SPEAKERS` | 0 | 0 = auto-detect, or set 2-20 |
| `SARVAM_BATCH_POLL_MS` / `_TIMEOUT_MS` | 3000 / 480000 | batch job polling |
| `SARVAM_LLM_MODEL` | `sarvam-105b` | `sarvam-m` is deprecated and rejected |

---

## 4. What the pipeline does

```
upload -> transcribing -> analyzing -> draft_ready -> in_review -> approved
                              \-> failed -> (reprocess)
```

1. **Speech to text** — Sarvam **Batch** API first (`with_diarization`,
   `timestamp_granularity=segment`). If the batch job fails, the pipeline falls
   back to 25-second REST chunks so a meeting is never stuck.
2. **Speakers** — diarization labels (`SPEAKER_00`) become `Speaker` rows with a
   stable `speakerId`. A manager maps each label to a project member; until then
   the API returns "Speaker 1".
3. **Extraction** — LLM with a strict JSON schema (zod validated). Every
   decision / question / action item must cite segment ids.
4. **Evidence validation** — ids that do not exist in *this* meeting are dropped,
   quotes are taken from the stored transcript, never from the model.
5. **Approval** — a manager edits and approves. Only then are tasks created, and
   only for approved items whose owner is a real project member. The unique index
   `(meetingId, actionItemId)` makes this idempotent.

---

## 5. API

Base path `/api/v1`. Cookies: `accessToken` (15m) + `refreshToken` (7d), both
httpOnly. Response envelope: `{ success, message, data }` /
`{ success, message, code, details }`.

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register-company`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `GET /auth/me` |
| Users | `GET /users`, `POST /users/invite`, `POST /users/accept-invite`, `PATCH /users/:id`, `DELETE /users/:id`, `GET/PATCH /users/me` |
| Company | `GET/PATCH /companies/me`, `GET /companies/me/dashboard` |
| Projects | `GET/POST /projects`, `GET/PATCH/DELETE /projects/:id`, members CRUD, `GET /projects/:id/dashboard`, **`GET /projects/:id/reports`** |
| Meetings | `POST /projects/:id/meetings`, `GET /projects/:id/meetings`, `GET /meetings/:id`, `/status`, `/transcript`, `/audio`, `/mom`, `/mom.pdf` |
| Speakers | **`GET /meetings/:id/speakers`**, **`PATCH /meetings/:id/speakers/:speakerId`** |
| Evidence | **`GET /meetings/:id/evidence/:evidenceId`** (segId or `meetingId:segId`) |
| Upload | **`POST /meetings/:id/upload-url`** → **`POST /meetings/:id/audio/upload`** (token, no cookie) |
| Review | `PATCH /meetings/:id/insights`, `POST /meetings/:id/approve`, `POST /meetings/:id/reprocess` |
| Retention | **`DELETE /meetings/:id/recording`** (audio + transcript + insights) |
| Tasks | `GET /tasks`, `GET /tasks/summary`, `POST /tasks`, `GET/PATCH/DELETE /tasks/:id`, `PATCH /tasks/:id/status`, **`POST /tasks/:id/comments`** |
| Notifications | `GET /notifications`, `GET /notifications/unread-count`, `PATCH /notifications/:id/read`, `PATCH /notifications/read-all` |
| Search | `GET /search?q=&projectId=` |

Bold = added for the full guide scope.

### Status names

The API uses `draft → uploaded → transcribing → analyzing → draft_ready →
in_review → approved` (plus `failed`). The project guide's names
(`queued`, `transcript_ready`, `review_required`, `completed`) are mapped in
`src/constants/enums.js` (`MEETING_STATUS_ALIASES`) so both vocabularies work.

---

## 6. Tests

```bash
npm test
```

Unit tests run without a database: date resolution, evidence id normalisation,
batch output parsing, speaker label naming, status aliases. The end-to-end check
(`npm run smoke`) needs a running server.

---

## 7. Security notes

- Every query is scoped by `companyId`; project routes pass `requireProjectRole`.
- Audio lives in a private directory and is streamed through an authenticated
  route — never a public URL.
- `DELETE /meetings/:id/recording` removes the audio, transcript and insights.
- Consent is required at upload and stored on the meeting.
- Passwords are bcrypt-hashed and never returned; refresh tokens are stored as
  sha256 hashes with rotation and reuse detection.
- Never log audio, transcripts or keys.
