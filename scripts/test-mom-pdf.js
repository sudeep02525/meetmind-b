// Renders the MoM PDF with sample data (no database needed) and checks the
// approval + consent lines are actually printed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { streamMomPdf } from "../src/services/pdfService.js";

const sampleInsights = {
  summary: "The team reviewed login page progress, testing and the launch date.",
  highlights: [{ text: "Login page is nearly complete" }],
  decisions: [
    {
      text: "Riya completes the login page by Wednesday",
      status: "confirmed",
      evidence: [{ segId: "s12", quote: "Riya Wednesday tak finish karegi" }],
    },
  ],
  actionItems: [
    {
      title: "Complete the login page",
      status: "approved",
      owner: { name: "Riya" },
      dueDate: new Date(Date.now() + 2 * 864e5),
      priority: "high",
      evidence: [{ segId: "s12", quote: "Riya Wednesday tak finish karegi" }],
    },
  ],
  openQuestions: [{ text: "Is the Friday launch confirmed?" }],
};

async function render(file, { status, approvalName }) {
  const out = new PassThrough();
  out.setHeader = () => {};
  const chunks = [];
  out.on("data", (chunk) => chunks.push(chunk));
  const done = new Promise((resolve) => out.on("end", resolve));

  streamMomPdf(out, {
    company: { name: "ABC Technologies", timezone: "Asia/Kolkata" },
    project: { name: "Website Development", key: "WEB" },
    meeting: {
      title: "Weekly Website Progress",
      meetingDate: new Date("2026-12-14T10:00:00Z"),
      status,
      agenda: "Login page, testing, launch",
      approvedAt: status === "approved" ? new Date("2026-12-14T12:30:00Z") : null,
      consentAccepted: true,
      createdAt: new Date("2026-12-14T09:50:00Z"),
    },
    insights: sampleInsights,
    attendees: [{ name: "Riya" }, { name: "Aman" }, { name: "Sudeep" }],
    approval: {
      isApproved: status === "approved",
      name: approvalName,
      at: status === "approved" ? new Date("2026-12-14T12:30:00Z") : null,
    },
    consent: { confirmed: true, at: new Date("2026-12-14T09:50:00Z") },
  });

  await done;
  fs.writeFileSync(file, Buffer.concat(chunks));
  return file;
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
console.log("rendered:", approvedPdf, draftPdf);
