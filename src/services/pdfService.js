import fs from "fs";
import PDFDocument from "pdfkit";
import { DateTime } from "luxon";

const WINDOWS_NIRMALA = "C:\\Windows\\Fonts\\Nirmala.ttc";
const LINUX_NOTO_DEVA_REG = "/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf";
const LINUX_NOTO_DEVA_BOLD = "/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf";

function registerUnicodeFonts(doc) {
  try {
    if (fs.existsSync(WINDOWS_NIRMALA)) {
      doc.registerFont("Body", WINDOWS_NIRMALA, "NirmalaUI");
      doc.registerFont("BodyBold", WINDOWS_NIRMALA, "NirmalaUI-Bold");
      return { regular: "Body", bold: "BodyBold" };
    }
    if (fs.existsSync(LINUX_NOTO_DEVA_REG)) {
      doc.registerFont("Body", LINUX_NOTO_DEVA_REG);
      doc.registerFont(
        "BodyBold",
        fs.existsSync(LINUX_NOTO_DEVA_BOLD) ? LINUX_NOTO_DEVA_BOLD : LINUX_NOTO_DEVA_REG
      );
      return { regular: "Body", bold: "BodyBold" };
    }
  } catch {
    // Fall back to built-in Helvetica if system font registration fails
  }
  return { regular: "Helvetica", bold: "Helvetica-Bold" };
}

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

function drawSectionHeading(doc, fonts, title) {
  if (doc.y > 720) doc.addPage();
  const y = doc.y;
  doc.rect(50, y + 2, 3, 14).fill("#0EA5E9");
  doc.font(fonts.bold).fontSize(12.5).fillColor("#0F243D").text(title, 60, y);
  doc.moveDown(0.35);
}

async function loadImageBuffer(src) {
  if (!src || typeof src !== "string") return null;
  try {
    if (src.startsWith("data:image/")) {
      const idx = src.indexOf(";base64,");
      if (idx === -1) return null;
      return Buffer.from(src.slice(idx + 8), "base64");
    }
    if (src.startsWith("http://") || src.startsWith("https://")) {
      const resp = await fetch(src, { signal: AbortSignal.timeout(3000) });
      if (!resp.ok) return null;
      return Buffer.from(await resp.arrayBuffer());
    }
  } catch {
    return null;
  }
  return null;
}

async function streamMomPdf(
  res,
  { company, project, meeting, insights, attendees, approval = {}, consent = {}, template = {} }
) {
  const timezone = company?.timezone || "Asia/Kolkata";
  const doc = new PDFDocument({
    size: "A4",
    bufferPages: true,
    margins: { top: 48, bottom: 62, left: 50, right: 50 },
  });
  const fonts = registerUnicodeFonts(doc);

  const safeTitle = (meeting.title || "minutes").replace(/[^a-z0-9-_]+/gi, "-").toLowerCase();
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${safeTitle}-mom.pdf"`);

  doc.pipe(res);

  const pageWidth = doc.page.width;
  const contentWidth = pageWidth - 100;
  const isApproved = Boolean(approval.isApproved);

  const [headerImgBuf, footerImgBuf, companyLogoBuf] = await Promise.all([
    loadImageBuffer(template.headerImageUrl),
    loadImageBuffer(template.footerImageUrl),
    template.headerImageUrl ? Promise.resolve(null) : loadImageBuffer(company?.logoUrl),
  ]);

  // Top brand accent strip
  doc.rect(0, 0, pageWidth, 6).fill("#0F243D");
  doc.rect(0, 6, pageWidth, 2).fill("#0EA5E9");

  // Designed Header Bar: custom header image OR fallback to company details
  const headerTop = 22;
  const orgLabel = [
    company?.name || "Verbexa",
    project?.name ? `${project.name}${project?.key ? ` (${project.key})` : ""}` : "",
  ]
    .filter(Boolean)
    .join("  •  ");

  let headerBottomY = headerTop + 26;
  if (headerImgBuf) {
    try {
      doc.image(headerImgBuf, 50, headerTop, { fit: [contentWidth - 110, 42] });
      headerBottomY = headerTop + 46;
    } catch {
      doc.font(fonts.bold).fontSize(9.5).fillColor("#0F243D").text(orgLabel, 50, headerTop, {
        width: contentWidth - 110,
      });
      headerBottomY = Math.max(doc.y + 4, headerTop + 26);
    }
  } else {
    let textX = 50;
    if (companyLogoBuf) {
      try {
        doc.image(companyLogoBuf, 50, headerTop - 2, { fit: [24, 24] });
        textX = 80;
      } catch {
        textX = 50;
      }
    }
    doc.font(fonts.bold).fontSize(9.5).fillColor("#0F243D").text(orgLabel, textX, headerTop + 3, {
      width: contentWidth - 110 - (textX - 50),
    });
    headerBottomY = Math.max(doc.y + 6, headerTop + 26);
  }

  // Right status badge in header
  const statusText = isApproved ? "APPROVED" : "DRAFT";
  const badgeBg = isApproved ? "#ECFDF5" : "#FFFBEB";
  const badgeFg = isApproved ? "#047857" : "#B45309";
  doc.roundedRect(pageWidth - 134, headerTop, 84, 20, 10).fill(badgeBg);
  doc.font(fonts.bold).fontSize(8).fillColor(badgeFg).text(statusText, pageWidth - 134, headerTop + 6, {
    width: 84,
    align: "center",
  });

  doc.y = headerBottomY;
  doc.moveTo(50, doc.y).lineTo(pageWidth - 50, doc.y).strokeColor("#E2E8F0").lineWidth(1).stroke();
  doc.moveDown(0.7);

  // Meeting Title
  doc.font(fonts.bold).fontSize(18).fillColor("#0F172A").text(meeting.title || "Minutes of Meeting", 50);
  doc.moveDown(0.45);

  // Metadata Summary Box
  const metaLines = [
    {
      text: `Date: ${formatDate(meeting.meetingDate, timezone)}   |   Status: ${String(meeting.status || "").toUpperCase()}`,
      color: "#334155",
      bold: false,
    },
  ];

  if (consent.confirmed && template.showConsent !== false) {
    metaLines.push({
      text: `Recording consent confirmed${consent.at ? ` on ${formatDate(consent.at, timezone)}` : ""} before the meeting was recorded.`,
      color: "#64748B",
      bold: false,
    });
  }
  if (meeting.agenda) {
    metaLines.push({ text: `Agenda: ${meeting.agenda}`, color: "#334155", bold: false });
  }
  if (attendees && attendees.length > 0) {
    metaLines.push({
      text: `Project Team: ${attendees.map((a) => a.name).join(", ")}`,
      color: "#334155",
      bold: false,
    });
  }

  const boxStartY = doc.y;
  let measuredHeight = 14;
  for (const line of metaLines) {
    doc.font(line.bold ? fonts.bold : fonts.regular).fontSize(9.5);
    measuredHeight += doc.heightOfString(line.text, { width: contentWidth - 24 }) + 3;
  }
  measuredHeight += 6;

  doc.roundedRect(50, boxStartY, contentWidth, measuredHeight, 8).fillAndStroke("#F8FAFC", "#E2E8F0");
  let lineY = boxStartY + 10;
  for (const line of metaLines) {
    doc.font(line.bold ? fonts.bold : fonts.regular).fontSize(9.5).fillColor(line.color).text(line.text, 62, lineY, {
      width: contentWidth - 24,
    });
    lineY = doc.y + 3;
  }

  doc.y = boxStartY + measuredHeight + 16;

  // Summary
  drawSectionHeading(doc, fonts, "Summary");
  doc.font(fonts.regular).fontSize(10).fillColor("#1E293B").text(insights?.summary || "No summary available.", 50, doc.y, {
    width: contentWidth,
    lineGap: 2,
  });
  doc.moveDown(0.9);

  // Highlights
  if (insights?.highlights?.length) {
    drawSectionHeading(doc, fonts, "Key Highlights");
    for (const h of insights.highlights) {
      doc.font(fonts.regular).fontSize(10).fillColor("#1E293B").text(`• ${h.text}`, 54, doc.y, {
        width: contentWidth - 4,
        lineGap: 2,
      });
      doc.moveDown(0.15);
    }
    doc.moveDown(0.75);
  }

  // Decisions
  const decisions = (insights?.decisions || []).filter((d) => d.status !== "rejected");
  drawSectionHeading(doc, fonts, "Decisions");
  if (decisions.length === 0) {
    doc.font(fonts.regular).fontSize(10).fillColor("#64748B").text("No confirmed decisions.", 54);
  } else {
    for (const d of decisions) {
      const tag = d.status === "confirmed" ? "[Confirmed]" : "[Draft]";
      doc.font(fonts.regular).fontSize(10).fillColor("#1E293B").text(`• ${tag} ${d.text}`, 54, doc.y, {
        width: contentWidth - 4,
        lineGap: 2,
      });
      if (d.evidence?.length && template.showEvidence !== false) {
        doc
          .font(fonts.regular)
          .fontSize(8.8)
          .fillColor("#0D9488")
          .text(`Evidence (${d.evidence[0].segId}): "${d.evidence[0].quote}"`, 64, doc.y + 1, {
            width: contentWidth - 14,
          });
      }
      doc.moveDown(0.35);
    }
  }
  doc.moveDown(0.6);

  // Action Items
  const actionItems = (insights?.actionItems || []).filter((a) => a.status !== "rejected");
  drawSectionHeading(doc, fonts, "Action Items");
  if (actionItems.length === 0) {
    doc.font(fonts.regular).fontSize(10).fillColor("#64748B").text("No action items.", 54);
  } else {
    for (const a of actionItems) {
      const owner = a.owner?.name || a.ownerNameRaw || "Unassigned";
      const due = formatDueDate(a.dueDate, timezone);
      doc
        .font(fonts.regular)
        .fontSize(10)
        .fillColor("#1E293B")
        .text(`• ${a.title}  —  Owner: ${owner} | Due: ${due} | Priority: ${a.priority || "medium"}`, 54, doc.y, {
          width: contentWidth - 4,
          lineGap: 2,
        });
      if (a.evidence?.length && template.showEvidence !== false) {
        doc
          .font(fonts.regular)
          .fontSize(8.8)
          .fillColor("#0D9488")
          .text(`Evidence (${a.evidence[0].segId}): "${a.evidence[0].quote}"`, 64, doc.y + 1, {
            width: contentWidth - 14,
          });
      }
      doc.moveDown(0.35);
    }
  }
  doc.moveDown(0.6);

  // Open Questions
  if (insights?.openQuestions?.length) {
    drawSectionHeading(doc, fonts, "Open Questions");
    for (const q of insights.openQuestions) {
      doc.font(fonts.regular).fontSize(10).fillColor("#1E293B").text(`• ${q.text}`, 54, doc.y, {
        width: contentWidth - 4,
        lineGap: 2,
      });
      doc.moveDown(0.15);
    }
  }

  // Designed Footer on every page: custom footer image OR fallback to company details
  const range = doc.bufferedPageRange();
  const footerLeft = `${company?.name || "Verbexa"}  ·  Evidence-linked Minutes of Meeting`;

  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const savedBottomMargin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const footerY = doc.page.height - 48;
    doc
      .moveTo(50, footerY - 8)
      .lineTo(pageWidth - 50, footerY - 8)
      .strokeColor("#E2E8F0")
      .lineWidth(0.75)
      .stroke();
    let renderedFooterImg = false;
    if (footerImgBuf) {
      try {
        doc.image(footerImgBuf, 50, footerY - 3, { fit: [contentWidth - 95, 28] });
        renderedFooterImg = true;
      } catch {
        renderedFooterImg = false;
      }
    }
    if (!renderedFooterImg) {
      doc.font(fonts.regular).fontSize(8.5).fillColor("#64748B").text(footerLeft, 50, footerY, {
        width: contentWidth - 80,
        lineBreak: false,
      });
    }
    doc
      .font(fonts.regular)
      .fontSize(8.5)
      .fillColor("#94A3B8")
      .text(`Page ${i + 1} of ${range.count}`, pageWidth - 130, footerY + 2, {
        width: 80,
        align: "right",
        lineBreak: false,
      });
    doc.page.margins.bottom = savedBottomMargin;
  }

  doc.end();
}

export { streamMomPdf };
export default { streamMomPdf };
