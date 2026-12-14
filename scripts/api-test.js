/**
 * API surface test — no database required.
 *
 * Boots the Express app in-process on an ephemeral port and checks the things
 * that must hold before any business logic runs: health, routing, the 404
 * envelope, the auth gate on every protected route, request validation, CORS,
 * helmet headers and malformed-JSON handling.
 *
 * Run: node scripts/api-test.js
 * (Business flows — register -> project -> meeting -> approve — need MongoDB.
 *  Use `npm run smoke` against a running server for those.)
 */

import assert from "node:assert/strict";
import { app } from "../src/app.js";

const results = [];

function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  const mark = ok ? "PASS" : "FAIL";
  console.log(`${mark}  ${name}${detail ? `  — ${detail}` : ""}`);
}

async function check(name, fn) {
  try {
    await fn();
    record(name, true);
  } catch (error) {
    record(name, false, error.message);
  }
}

const server = app.listen(0);
await new Promise((resolve) => server.once("listening", resolve));
const base = `http://127.0.0.1:${server.address().port}`;

async function call(path, options = {}) {
  const res = await fetch(`${base}${path}`, {
    redirect: "manual",
    headers: { "content-type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  let body = null;
  const text = await res.text();
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { res, body, text };
}

// ---------------------------------------------------------------- health
await check("GET /health returns 200 and a success envelope", async () => {
  const { res, body } = await call("/health");
  assert.equal(res.status, 200);
  assert.equal(body.success, true);
});

await check("GET /api/v1/health returns 200", async () => {
  const { res, body } = await call("/api/v1/health");
  assert.equal(res.status, 200);
  assert.equal(body.success, true);
});

// ---------------------------------------------------------------- routing
await check("unknown route returns 404 with a code", async () => {
  const { res, body } = await call("/api/v1/definitely-not-a-route");
  assert.equal(res.status, 404);
  assert.equal(body.success, false);
  assert.ok(body.code, "404 body must carry a code");
});

await check("malformed JSON body returns 400, not a crash", async () => {
  const res = await fetch(`${base}/api/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{ this is not json",
  });
  assert.ok([400, 422].includes(res.status), `expected 400/422, got ${res.status}`);
});

// ---------------------------------------------------------------- validation
await check("POST /auth/login with an empty body returns VALIDATION_ERROR", async () => {
  const { res, body } = await call("/api/v1/auth/login", { method: "POST", body: "{}" });
  assert.equal(res.status, 400);
  assert.equal(body.success, false);
  assert.equal(body.code, "VALIDATION_ERROR");
  assert.ok(Array.isArray(body.details) && body.details.length > 0, "details must list fields");
});

await check("POST /auth/login with a bad email returns VALIDATION_ERROR", async () => {
  const { res, body } = await call("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "not-an-email", password: "" }),
  });
  assert.equal(res.status, 400);
  assert.equal(body.code, "VALIDATION_ERROR");
});

await check("POST /auth/register-company rejects a weak password", async () => {
  const { res, body } = await call("/api/v1/auth/register-company", {
    method: "POST",
    body: JSON.stringify({
      companyName: "ABC Technologies",
      adminName: "Sudeep Das",
      email: "sudeep@abc.com",
      password: "123",
    }),
  });
  assert.equal(res.status, 400);
  assert.equal(body.code, "VALIDATION_ERROR");
});

// ---------------------------------------------------------------- auth gate
const PROTECTED = [
  ["GET", "/api/v1/auth/me"],
  ["GET", "/api/v1/projects"],
  ["POST", "/api/v1/projects"],
  ["GET", "/api/v1/projects/65f000000000000000000001"],
  ["GET", "/api/v1/projects/65f000000000000000000001/reports"],
  ["GET", "/api/v1/projects/65f000000000000000000001/dashboard"],
  ["GET", "/api/v1/tasks"],
  ["GET", "/api/v1/tasks/summary"],
  ["POST", "/api/v1/tasks/65f000000000000000000002/comments"],
  ["GET", "/api/v1/notifications"],
  ["GET", "/api/v1/notifications/unread-count"],
  ["GET", "/api/v1/meetings/65f000000000000000000003"],
  ["GET", "/api/v1/meetings/65f000000000000000000003/transcript"],
  ["GET", "/api/v1/meetings/65f000000000000000000003/speakers"],
  ["PATCH", "/api/v1/meetings/65f000000000000000000003/speakers/spk_1"],
  ["POST", "/api/v1/meetings/65f000000000000000000003/upload-url"],
  ["POST", "/api/v1/meetings/65f000000000000000000003/approve"],
  ["POST", "/api/v1/meetings/65f000000000000000000003/reprocess"],
  ["DELETE", "/api/v1/meetings/65f000000000000000000003/recording"],
  ["GET", "/api/v1/users"],
  ["GET", "/api/v1/companies/me"],
  ["GET", "/api/v1/search?q=login"],
];

for (const [method, path] of PROTECTED) {
  await check(`${method} ${path.replace("/api/v1", "")} is blocked without a session`, async () => {
    const { res, body } = await call(path, { method });
    assert.equal(res.status, 401, `expected 401, got ${res.status}`);
    assert.equal(body.success, false);
    assert.ok(
      ["UNAUTHENTICATED", "TOKEN_EXPIRED"].includes(body.code),
      `unexpected code: ${body.code}`
    );
  });
}

// the upload endpoint is token-authenticated, not cookie-authenticated
await check("POST /meetings/:id/audio/upload rejects a missing upload token", async () => {
  const res = await fetch(`${base}/api/v1/meetings/65f000000000000000000003/audio/upload`, {
    method: "POST",
  });
  assert.ok(res.status >= 400 && res.status < 500, `expected a 4xx, got ${res.status}`);
});

// ---------------------------------------------------------------- headers
await check("helmet sets the basic security headers", async () => {
  const { res } = await call("/health");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.ok(res.headers.get("x-frame-options") || res.headers.get("content-security-policy"));
});

await check("CORS allows the frontend origin with credentials", async () => {
  const res = await fetch(`${base}/api/v1/auth/me`, {
    method: "OPTIONS",
    headers: {
      origin: "http://localhost:3000",
      "access-control-request-method": "GET",
    },
  });
  const allowOrigin = res.headers.get("access-control-allow-origin");
  assert.equal(allowOrigin, "http://localhost:3000");
  assert.equal(res.headers.get("access-control-allow-credentials"), "true");
});

await check("a disallowed origin gets no allow-origin header", async () => {
  const res = await fetch(`${base}/api/v1/auth/me`, {
    method: "OPTIONS",
    headers: { origin: "http://evil.example.com", "access-control-request-method": "GET" },
  });
  assert.notEqual(res.headers.get("access-control-allow-origin"), "http://evil.example.com");
});

// ---------------------------------------------------------------- summary
server.close();

const passed = results.filter((item) => item.ok).length;
const failed = results.length - passed;

console.log("\n---------------------------------------------");
console.log(`checks: ${results.length}   pass: ${passed}   fail: ${failed}`);
if (failed) {
  console.log("failed checks:");
  for (const item of results.filter((r) => !r.ok)) console.log(`  - ${item.name}: ${item.detail}`);
}
console.log("---------------------------------------------");

process.exit(failed ? 1 : 0);
