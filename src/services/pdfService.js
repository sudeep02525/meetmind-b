import PDFDocument from "pdfkit";
import { DateTime } from "luxon";

function formatDate(dateVal, timezone = "Asia/Kolkata") {
  if (!dateVal) return "—";
  const dt = DateTime.fromJSDate(new Date(dateVal), { zone: timezone });
  return dt.isValid ? dt.toFormat("dd LLL yyyy, hh:mm a") : "—";
}

function formatDueDate(dateVal, timezone = "Asia/Kolkata") {
  if (!dateVal) return "No due date";
  const dt = DateTime.fromJSDate(new Date(dateVal), { zone: timezone });
  return dt.isValid ? dt.toFormat("dd LLL yyyy") : "No due date";
}

function streamMomPdf(res, { company, project, meeting, insights, attendees, approval = {}, consent = {}, template = {} }) {
  const timezone = company?.timezone || "Asia/Kolkata";
  const doc = new PDFDocument({ margin: 50, size: "A4" });

  const safeTitle = (meeting.title || "minutes").replace(/[^a-z0-9-_]+/gi, "-").toLowerCase();
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${safeTitle}-mom.pdf"`);

  doc.pipe(res);

  // Header
  doc.fontSize(10).fillColor("#4F46E5").text(`${company?.name || "MeetMind"} • ${project?.name || ""} (${project?.key || ""})`);
  if (template.headerText) {
    doc.moveDown(0.2);
    doc.fontSize(9).fillColor("#64748B").text(template.headerText);
  }
  doc.moveDown(0.3);
  doc.fontSize(20).fillColor("#0F172A").text(meeting.title || "Minutes of Meeting");
  doc.moveDown(0.3);
  doc
    .fontSize(10)
    .fillColor("#475569")
    .text(
      `Date: ${formatDate(meeting.meetingDate, timezone)}   |   Status: ${String(meeting.status || "").toUpperCase()}`
    );

  // Approval identity + consent: the two lines that make this an official record
  const isApproved = Boolean(approval.isApproved);
  doc.moveDown(0.3);
  doc
    .fontSize(9.5)
    .fillColor(isApproved ? "#059669" : "#B45309")
    .text(
      isApproved
        ? `Approved by ${approval.name || "a project manager"}${
            approval.at ? ` on ${formatDate(approval.at, timezone)}` : ""
          }`
        : "Draft — not yet approved by a project manager"
    );

  if (consent.confirmed && template.showConsent !== false) {
    doc
      .fontSize(9)
      .fillColor("#64748B")
      .text(
        `Recording consent confirmed${
          consent.at ? ` on ${formatDate(consent.at, timezone)}` : ""
        } before the meeting was recorded.`
      );
  }

  if (meeting.agenda) {
    doc.moveDown(0.3);
    doc.fontSize(10).fillColor("#334155").text(`Agenda: ${meeting.agenda}`);
  }

  if (attendees && attendees.length > 0) {
    doc.moveDown(0.3);
    doc
      .fontSize(10)
      .fillColor("#334155")
      .text(`Project Team: ${attendees.map((a) => a.name).join(", ")}`);
  }

  doc.moveDown(0.8);
  doc.moveTo(50, doc.y).lineTo(545, doc.y).strokeColor("#E2E8F0").stroke();
  doc.moveDown(0.8);

  // Summary
  doc.fontSize(13).fillColor("#0F172A").text("Summary");
  doc.moveDown(0.3);
  doc.fontSize(10.5).fillColor("#1E293B").text(insights?.summary || "No summary available.");
  doc.moveDown(0.8);

  // Highlights
  if (insights?.highlights?.length) {
    doc.fontSize(13).fillColor("#0F172A").text("Key Highlights");
    doc.moveDown(0.3);
    for (const h of insights.highlights) {
      doc.fontSize(10.5).fillColor("#1E293B").text(`• ${h.text}`);
    }
    doc.moveDown(0.8);
  }

  // Decisions
  const decisions = (insights?.decisions || []).filter((d) => d.status !== "rejected");
  doc.fontSize(13).fillColor("#0F172A").text("Decisions");
  doc.moveDown(0.3);
  if (decisions.length === 0) {
    doc.fontSize(10).fillColor("#64748B").text("No confirmed decisions.");
  } else {
    for (const d of decisions) {
      const tag = d.status === "confirmed" ? "[Confirmed]" : "[Draft]";
      doc.fontSize(10.5).fillColor("#1E293B").text(`• ${tag} ${d.text}`);
      if (d.evidence?.length && template.showEvidence !== false) {
        doc
          .fontSize(9)
          .fillColor("#0D9488")
          .text(`  Evidence (${d.evidence[0].segId}): "${d.evidence[0].quote}"`);
      }
      doc.moveDown(0.2);
    }
  }
  doc.moveDown(0.6);

  // Action Items
  const actionItems = (insights?.actionItems || []).filter((a) => a.status !== "rejected");
  doc.fontSize(13).fillColor("#0F172A").text("Action Items");
  doc.moveDown(0.3);
  if (actionItems.length === 0) {
    doc.fontSize(10).fillColor("#64748B").text("No action items.");
  } else {
    for (const a of actionItems) {
      const owner = a.owner?.name || a.ownerNameRaw || "Unassigned";
      const due = formatDueDate(a.dueDate, timezone);
      doc
        .fontSize(10.5)
        .fillColor("#1E293B")
        .text(`• ${a.title}  —  Owner: ${owner} | Due: ${due} | Priority: ${a.priority || "medium"}`);
      if (a.evidence?.length && template.showEvidence !== false) {
        doc
          .fontSize(9)
          .fillColor("#0D9488")
          .text(`  Evidence (${a.evidence[0].segId}): "${a.evidence[0].quote}"`);
      }
      doc.moveDown(0.2);
    }
  }
  doc.moveDown(0.6);

  // Open Questions
  if (insights?.openQuestions?.length) {
    doc.fontSize(13).fillColor("#0F172A").text("Open Questions");
    doc.moveDown(0.3);
    for (const q of insights.openQuestions) {
      doc.fontSize(10.5).fillColor("#1E293B").text(`• ${q.text}`);
    }
  }

  if (template.footerText) {
    doc.moveDown(1);
    doc.fontSize(8.5).fillColor("#94A3B8").text(template.footerText);
  }

  doc.end();
}

export { streamMomPdf };
export default { streamMomPdf };
