// Renders the MoM PDF with sample data (no database needed) and checks
// single-page, multi-page, and custom header/footer image rendering.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { streamMomPdf } from "../src/services/pdfService.js";

// Minimal 1x1 transparent PNG data URI to exercise custom header/footer image paths
const SAMPLE_PNG_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const sampleInsights = {
  summary:
    "Sign-up flow cross testing completed with zero blocker bugs. Front-end पर checkout UI लगभग 90% तैयार है। Guest checkout के लिए SMS OTP verification और email confirmation पर निर्णय लिया गया।",
  highlights: [
    { text: "Page load time improved by 35% this week." },
    { text: "Checkout UI is 90% complete with responsive fixes remaining." },
  ],
  decisions: [
    {
      text: "Go live with Razorpay for UPI and cards first; skip Stripe until phase two.",
      status: "confirmed",
      evidence: [{ segId: "s12", quote: "Riya Wednesday tak finish karegi" }],
    },
    {
      text: "Keep email confirmation for launch; move SMS OTP to next sprint.",
      status: "confirmed",
      evidence: [{ segId: "s18", quote: "Email confirmation launch ke liye kaafi hai" }],
    },
  ],
  actionItems: [
    {
      _id: "a1",
      title: "Finish checkout responsive fixes and payment success screen",
      status: "approved",
      owner: { name: "Piyush Patwa" },
      dueDate: new Date("2026-12-23T12:30:00Z"),
      priority: "high",
      evidence: [{ segId: "s12", quote: "Checkout fixes Piyush complete karega" }],
    },
    {
      _id: "a2",
      title: "Complete Razorpay webhook verification API and staging deploy",
      status: "approved",
      owner: { name: "Anam" },
      dueDate: new Date("2026-12-24T12:30:00Z"),
      priority: "high",
      evidence: [{ segId: "s19", quote: "Anam webhook API deploy karegi" }],
    },
    {
      _id: "a3",
      title: "Close updated QA checklist and client sign-off",
      status: "approved",
      owner: { name: "Faraz" },
      dueDate: new Date("2026-12-25T12:30:00Z"),
      priority: "medium",
      evidence: [{ segId: "s22", quote: "Faraz QA sign-off close karega" }],
    },
  ],
  openQuestions: [
    { text: "Staging-चं SSL certificate Friday संध्याकाळी 6 वाजण्याच्या deploy-च्या आधी rotate करायचं की नंतर?" },
  ],
};

async function render(file, { status, approvalName, extraActionItems = 0, template = {} }) {
  const out = new PassThrough();
  out.setHeader = () => {};
  const chunks = [];
  out.on("data", (chunk) => chunks.push(chunk));
  const done = new Promise((resolve) => out.on("end", resolve));

  const actionItems = [...sampleInsights.actionItems];
  for (let i = 0; i < extraActionItems; i++) {
    actionItems.push({
      _id: `extra-${i}`,
      title: `Follow-up verification task #${i + 4} for deployment readiness`,
      status: "approved",
      owner: { name: "Sudeep Das" },
      dueDate: new Date("2026-12-28T12:30:00Z"),
      priority: i % 2 === 0 ? "medium" : "low",
    });
  }

  await streamMomPdf(out, {
    company: { name: "Verbexa", timezone: "Asia/Kolkata" },
    project: { name: "Website Development", key: "WEB" },
    meeting: {
      title: "Test1",
      meetingDate: new Date("2026-12-18T04:30:00Z"),
      durationSec: 1085,
      status,
      agenda:
        "Sign-up flow status\nCheckout UI and guest checkout verification\nPayment gateway and confirmation decisions",
      approvedAt: status === "approved" ? new Date("2026-12-18T08:55:00Z") : null,
      consentAccepted: true,
      createdAt: new Date("2026-12-18T08:55:00Z"),
    },
    insights: { ...sampleInsights, actionItems },
    attendees: [
      { name: "Sudeep Das" },
      { name: "Anam" },
      { name: "Piyush Patwa" },
      { name: "Faraz" },
      { name: "Ahmad" },
    ],
    createdByName: "Sudeep Das",
    taskByActionItemId: {
      a1: { status: "todo", code: "WEB-1" },
      a2: { status: "in_progress", code: "WEB-2" },
      a3: { status: "done", code: "WEB-3" },
    },
    approval: {
      isApproved: status === "approved",
      name: approvalName,
      at: status === "approved" ? new Date("2026-12-18T08:55:00Z") : null,
    },
    consent: { confirmed: true, at: new Date("2026-12-18T08:55:00Z") },
    template,
  });

  await done;
  const buf = Buffer.concat(chunks);
  assert.ok(buf.subarray(0, 5).toString("ascii") === "%PDF-", "Expected valid PDF header");
  fs.writeFileSync(file, buf);
  return { file, bytes: buf.length };
}

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "meetmind-mom-pdf-"));
const approvedPdf = await render(path.join(outDir, "mom-approved.pdf"), {
  status: "approved",
  approvalName: "Sudeep Das",
});
const draftPdf = await render(path.join(outDir, "mom-draft.pdf"), {
  status: "draft_ready",
  approvalName: "",
});
const multiPagePdf = await render(path.join(outDir, "mom-multipage-branded.pdf"), {
  status: "approved",
  approvalName: "Sudeep Das",
  extraActionItems: 14,
  template: {
    headerImageUrl: SAMPLE_PNG_DATA_URI,
    footerImageUrl: SAMPLE_PNG_DATA_URI,
    showEvidence: true,
    showConsent: true,
  },
});
console.log("rendered:", approvedPdf, draftPdf, multiPagePdf);
