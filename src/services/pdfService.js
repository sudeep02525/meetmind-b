import fs from "fs";
import PDFDocument from "pdfkit";
import { DateTime } from "luxon";

const WINDOWS_NIRMALA = "C:\\Windows\\Fonts\\Nirmala.ttc";
const LINUX_NOTO_DEVA_REG = "/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf";
const LINUX_NOTO_DEVA_BOLD = "/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf";

const COLORS = {
  navy: "#0F243D",
  navyLight: "#16304F",
  teal: "#0D9488",
  tealSoft: "#CCFBF1",
  ink: "#0F172A",
  body: "#1E293B",
  muted: "#64748B",
  subtle: "#94A3B8",
  surfaceBox: "#F8FAFC",
  border: "#E2E8F0",
  borderStrong: "#CBD5E1",
  approvedBg: "#D1FAE5",
  approvedFg: "#065F46",
  draftBg: "#FEF3C7",
  draftFg: "#92400E",
  highBg: "#FEE2E2",
  highFg: "#B91C1C",
  medBg: "#FEF3C7",
  medFg: "#B45309",
  lowBg: "#F1F5F9",
  lowFg: "#475569",
};

const PAGE_MARGINS = { top: 68, bottom: 54, left: 36, right: 36 };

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

function formatShortDate(dateVal, timezone = "Asia/Kolkata") {
  if (!dateVal) return "—";
  const dt = DateTime.fromJSDate(new Date(dateVal), { zone: timezone });
  return dt.isValid ? dt.toFormat("dd LLL yyyy") : "—";
}

function formatDueDate(dateVal, timezone = "Asia/Kolkata") {
  if (!dateVal) return "No due date";
  const dt = DateTime.fromJSDate(new Date(dateVal), { zone: timezone });
  return dt.isValid ? dt.toFormat("dd LLL yyyy") : "No due date";
}

function formatDurationLabel(durationSec) {
  const secs = Number(durationSec) || 0;
  if (secs <= 0) return "—";
  const mins = Math.floor(secs / 60);
  const rem = Math.round(secs % 60);
  if (mins === 0) return `${rem}s`;
  return rem > 0 ? `${mins}m ${String(rem).padStart(2, "0")}s` : `${mins}m`;
}

function formatMeetingStatus(status, isApproved) {
  if (isApproved || status === "approved") return "Approved";
  if (status === "in_review") return "In review";
  if (status === "draft_ready") return "Draft ready";
  return String(status || "Draft").replace(/_/g, " ");
}

function formatTaskStatusLabel(taskInfo, actionStatus) {
  if (taskInfo?.status) {
    if (taskInfo.status === "todo") return "Open";
    if (taskInfo.status === "in_progress") return "In progress";
    if (taskInfo.status === "blocked") return "Blocked";
    if (taskInfo.status === "done") return "Done";
  }
  return actionStatus === "approved" ? "Open" : "Draft";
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

function bodyBottom(doc) {
  return doc.page.height - PAGE_MARGINS.bottom;
}

function ensureSpace(doc, neededHeight) {
  if (doc.y <= PAGE_MARGINS.top + 1) return false;
  if (doc.y + neededHeight > bodyBottom(doc)) {
    doc.addPage();
    doc.y = PAGE_MARGINS.top;
    return true;
  }
  return false;
}

function drawSectionLabel(doc, fonts, title, x = PAGE_MARGINS.left, y = doc.y) {
  doc.font(fonts.bold).fontSize(8.5).fillColor(COLORS.teal).text(title.toUpperCase(), x, y, {
    characterSpacing: 0.7,
    lineBreak: false,
  });
}

function drawPill(doc, fonts, { text, x, y, bg, fg, width, height = 18, fontSize = 7.5 }) {
  const pillW = width || Math.max(46, doc.font(fonts.bold).fontSize(fontSize).widthOfString(text) + 18);
  doc.roundedRect(x, y, pillW, height, height / 2).fill(bg);
  doc.font(fonts.bold).fontSize(fontSize).fillColor(fg).text(text, x, y + (height - fontSize) / 2 - 1, {
    width: pillW,
    align: "center",
    lineBreak: false,
  });
  return pillW;
}

function parseAgendaItems(agenda) {
  const raw = String(agenda || "").trim();
  if (!raw) return [];
  const lines = raw
    .split(/\r?\n+/)
    .map((line) => line.replace(/^\d+[\).\s-]+/, "").trim())
    .filter(Boolean);
  if (lines.length > 1) return lines;
  return [raw];
}

function drawActionTableHeader(doc, fonts, cols, startX, y, totalWidth) {
  doc.font(fonts.bold).fontSize(7.2).fillColor(COLORS.muted);
  let x = startX;
  for (const col of cols) {
    doc.text(col.label, x, y, { width: col.width, lineBreak: false });
    x += col.width;
  }
  const lineY = y + 14;
  doc
    .moveTo(startX, lineY)
    .lineTo(startX + totalWidth, lineY)
    .strokeColor(COLORS.borderStrong)
    .lineWidth(0.9)
    .stroke();
  return lineY + 8;
}

function drawPageChrome(
  doc,
  fonts,
  {
    pageIndex,
    totalPages,
    company,
    meeting,
    headerImgBuf,
    footerImgBuf,
    companyLogoBuf,
    timezone,
    isApproved,
  }
) {
  const pageWidth = doc.page.width;
  const pageHeight = doc.page.height;
  const contentWidth = pageWidth - PAGE_MARGINS.left - PAGE_MARGINS.right;
  const savedTop = doc.page.margins.top;
  const savedBottom = doc.page.margins.bottom;

  doc.page.margins.top = 0;
  doc.page.margins.bottom = 0;

  // --- Static Header (y = 0 .. 58) ---
  if (headerImgBuf) {
    try {
      doc.image(headerImgBuf, PAGE_MARGINS.left, 10, {
        fit: [contentWidth, 42],
        valign: "center",
      });
    } catch {
      drawDefaultHeader(doc, fonts, { company, meeting, companyLogoBuf, timezone, isApproved, contentWidth, pageWidth });
    }
  } else {
    drawDefaultHeader(doc, fonts, { company, meeting, companyLogoBuf, timezone, isApproved, contentWidth, pageWidth });
  }

  doc
    .moveTo(PAGE_MARGINS.left, 58)
    .lineTo(pageWidth - PAGE_MARGINS.right, 58)
    .strokeColor(COLORS.teal)
    .lineWidth(1.4)
    .stroke();

  // --- Static Footer (y = pageHeight - 46 .. pageHeight) ---
  const footerLineY = pageHeight - 44;
  const footerTextY = pageHeight - 33;

  doc
    .moveTo(PAGE_MARGINS.left, footerLineY)
    .lineTo(pageWidth - PAGE_MARGINS.right, footerLineY)
    .strokeColor(COLORS.teal)
    .lineWidth(1.1)
    .stroke();

  let renderedFooterImg = false;
  if (footerImgBuf) {
    try {
      doc.image(footerImgBuf, PAGE_MARGINS.left, pageHeight - 40, {
        fit: [contentWidth - 84, 30],
        valign: "center",
      });
      renderedFooterImg = true;
    } catch {
      renderedFooterImg = false;
    }
  }

  if (!renderedFooterImg) {
    const companyName = company?.name || "Verbexa";
    const dateLabel = formatShortDate(meeting.meetingDate || meeting.createdAt, timezone);
    const centerText = `Confidential · Minutes of Meeting — ${meeting.title || "Meeting"} · ${dateLabel}`;

    doc.font(fonts.bold).fontSize(8.5).fillColor(COLORS.navy).text(companyName, PAGE_MARGINS.left, footerTextY, {
      width: 110,
      lineBreak: false,
      ellipsis: true,
    });

    doc
      .font(fonts.regular)
      .fontSize(8)
      .fillColor(COLORS.muted)
      .text(centerText, PAGE_MARGINS.left + 112, footerTextY + 0.5, {
        width: contentWidth - 190,
        align: "center",
        lineBreak: false,
        ellipsis: true,
      });
  }

  doc
    .font(fonts.regular)
    .fontSize(8)
    .fillColor(COLORS.muted)
    .text(`Page ${pageIndex + 1} of ${totalPages}`, pageWidth - PAGE_MARGINS.right - 72, footerTextY + 0.5, {
      width: 72,
      align: "right",
      lineBreak: false,
    });

  doc.page.margins.top = savedTop;
  doc.page.margins.bottom = savedBottom;
}

function drawDefaultHeader(
  doc,
  fonts,
  { company, meeting, companyLogoBuf, timezone, contentWidth, pageWidth }
) {
  const companyName = company?.name || "Verbexa";
  let textX = PAGE_MARGINS.left;
  let drewLogo = false;

  if (companyLogoBuf) {
    try {
      doc.image(companyLogoBuf, PAGE_MARGINS.left, 15, { fit: [24, 24] });
      textX = PAGE_MARGINS.left + 32;
      drewLogo = true;
    } catch {
      drewLogo = false;
    }
  }

  if (!drewLogo) {
    doc.roundedRect(PAGE_MARGINS.left, 16, 22, 22, 5).fill(COLORS.navy);
    doc
      .font(fonts.bold)
      .fontSize(11)
      .fillColor("#FFFFFF")
      .text(companyName.charAt(0).toUpperCase() || "V", PAGE_MARGINS.left, 21, {
        width: 22,
        align: "center",
        lineBreak: false,
      });
    textX = PAGE_MARGINS.left + 30;
  }

  doc
    .font(fonts.bold)
    .fontSize(11)
    .fillColor(COLORS.navy)
    .text(companyName, textX, 21, {
      width: contentWidth - 190,
      lineBreak: false,
      ellipsis: true,
    });

  doc
    .font(fonts.bold)
    .fontSize(8)
    .fillColor(COLORS.navy)
    .text("MINUTES OF MEETING", pageWidth - PAGE_MARGINS.right - 165, 16, {
      width: 165,
      align: "right",
      lineBreak: false,
    });

  const dateStr = formatShortDate(meeting.meetingDate || meeting.createdAt, timezone);
  doc
    .font(fonts.regular)
    .fontSize(7.5)
    .fillColor(COLORS.muted)
    .text(`Confidential · ${dateStr}`, pageWidth - PAGE_MARGINS.right - 165, 28, {
      width: 165,
      align: "right",
      lineBreak: false,
    });
}

async function streamMomPdf(
  res,
  {
    company,
    project,
    meeting,
    insights,
    attendees = [],
    taskByActionItemId = {},
    createdByName = "",
    approval = {},
    consent = {},
    template = {},
  }
) {
  const timezone = company?.timezone || "Asia/Kolkata";
  const doc = new PDFDocument({
    size: "A4",
    bufferPages: true,
    margins: PAGE_MARGINS,
  });
  const fonts = registerUnicodeFonts(doc);

  const safeTitle = (meeting.title || "minutes").replace(/[^a-z0-9-_]+/gi, "-").toLowerCase();
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${safeTitle}-mom.pdf"`);

  doc.pipe(res);

  const pageWidth = doc.page.width;
  const contentWidth = pageWidth - PAGE_MARGINS.left - PAGE_MARGINS.right;
  const isApproved = Boolean(approval.isApproved);

  const [headerImgBuf, footerImgBuf, companyLogoBuf] = await Promise.all([
    loadImageBuffer(template.headerImageUrl),
    loadImageBuffer(template.footerImageUrl),
    template.headerImageUrl ? Promise.resolve(null) : loadImageBuffer(company?.logoUrl),
  ]);

  // =========================================================================
  // 1. HERO BANNER
  // =========================================================================
  doc.y = PAGE_MARGINS.top;
  const heroY = doc.y;
  const heroTextWidth = contentWidth - 140;
  const heroEyebrow = project?.name
    ? `PROJECT MEETING · ${project.name.toUpperCase()}${project?.key ? ` (${project.key})` : ""}`
    : "PROJECT MEETING";
  const heroTitle = meeting.title || "Minutes of Meeting";
  const heroSubtitle =
    meeting.agenda?.trim() ||
    (project?.name ? `${project.name} workspace meeting summary` : "Evidence-linked meeting minutes");

  doc.font(fonts.bold).fontSize(19);
  const titleHeight = doc.heightOfString(heroTitle, { width: heroTextWidth });
  doc.font(fonts.regular).fontSize(9.5);
  const subHeight = doc.heightOfString(heroSubtitle, { width: heroTextWidth });
  const heroHeight = Math.max(76, 16 + 14 + titleHeight + 4 + subHeight + 16);

  doc.roundedRect(PAGE_MARGINS.left, heroY, contentWidth, heroHeight, 6).fill(COLORS.navy);

  doc
    .font(fonts.bold)
    .fontSize(7.5)
    .fillColor("#93C5FD")
    .text(heroEyebrow, PAGE_MARGINS.left + 18, heroY + 14, {
      width: heroTextWidth,
      characterSpacing: 0.6,
      lineBreak: false,
      ellipsis: true,
    });

  doc
    .font(fonts.bold)
    .fontSize(19)
    .fillColor("#FFFFFF")
    .text(heroTitle, PAGE_MARGINS.left + 18, heroY + 27, {
      width: heroTextWidth,
    });

  doc
    .font(fonts.regular)
    .fontSize(9.5)
    .fillColor("#CBD5E1")
    .text(heroSubtitle, PAGE_MARGINS.left + 18, doc.y + 3, {
      width: heroTextWidth,
      lineGap: 1.5,
    });

  const heroStatusText = isApproved
    ? "APPROVED"
    : String(meeting.status || "DRAFT").replace(/_/g, " ").toUpperCase();
  drawPill(doc, fonts, {
    text: heroStatusText,
    x: PAGE_MARGINS.left + contentWidth - 102,
    y: heroY + heroHeight / 2 - 10,
    width: 84,
    height: 20,
    fontSize: 7.5,
    bg: isApproved ? COLORS.approvedBg : COLORS.draftBg,
    fg: isApproved ? COLORS.approvedFg : COLORS.draftFg,
  });

  doc.y = heroY + heroHeight + 12;

  // =========================================================================
  // 2. METADATA GRID BOX
  // =========================================================================
  const metaY = doc.y;
  const row1Height = 42;
  const row2Height = 42;
  const metaHeight = row1Height + row2Height;

  doc
    .roundedRect(PAGE_MARGINS.left, metaY, contentWidth, metaHeight, 6)
    .fillAndStroke(COLORS.surfaceBox, COLORS.border);

  // Horizontal divider between row 1 and row 2
  doc
    .moveTo(PAGE_MARGINS.left, metaY + row1Height)
    .lineTo(PAGE_MARGINS.left + contentWidth, metaY + row1Height)
    .strokeColor(COLORS.border)
    .lineWidth(0.75)
    .stroke();

  const row1Cols = [
    {
      label: "DATE & TIME",
      value: formatDate(meeting.meetingDate || meeting.createdAt, timezone),
      width: contentWidth * 0.27,
    },
    {
      label: "PROJECT",
      value: project?.name ? `${project.name}${project?.key ? ` (${project.key})` : ""}` : "—",
      width: contentWidth * 0.23,
    },
    {
      label: "DURATION",
      value: formatDurationLabel(meeting.durationSec),
      width: contentWidth * 0.22,
    },
    {
      label: "RECORDING CONSENT",
      value:
        consent.confirmed && template.showConsent !== false
          ? consent.at
            ? formatDate(consent.at, timezone)
            : "Confirmed"
          : "Not recorded",
      width: contentWidth * 0.28,
    },
  ];

  let cellX = PAGE_MARGINS.left;
  row1Cols.forEach((cell, idx) => {
    if (idx > 0) {
      doc
        .moveTo(cellX, metaY)
        .lineTo(cellX, metaY + row1Height)
        .strokeColor(COLORS.border)
        .lineWidth(0.75)
        .stroke();
    }
    doc
      .font(fonts.bold)
      .fontSize(6.8)
      .fillColor(COLORS.muted)
      .text(cell.label, cellX + 10, metaY + 9, {
        width: cell.width - 16,
        lineBreak: false,
      });
    doc
      .font(fonts.bold)
      .fontSize(8.5)
      .fillColor(COLORS.ink)
      .text(cell.value, cellX + 10, metaY + 21, {
        width: cell.width - 16,
        lineBreak: false,
        ellipsis: true,
      });
    cellX += cell.width;
  });

  const row2Cols = [
    {
      label: "CREATED BY",
      value: createdByName || "—",
      width: contentWidth * 0.27,
    },
    {
      label: "APPROVED BY",
      value: approval.name || "Pending approval",
      width: contentWidth * 0.23,
    },
    {
      label: "STATUS",
      value: formatMeetingStatus(meeting.status, isApproved),
      width: contentWidth * 0.5,
    },
  ];

  cellX = PAGE_MARGINS.left;
  const row2Y = metaY + row1Height;
  row2Cols.forEach((cell, idx) => {
    if (idx > 0) {
      doc
        .moveTo(cellX, row2Y)
        .lineTo(cellX, row2Y + row2Height)
        .strokeColor(COLORS.border)
        .lineWidth(0.75)
        .stroke();
    }
    doc
      .font(fonts.bold)
      .fontSize(6.8)
      .fillColor(COLORS.muted)
      .text(cell.label, cellX + 10, row2Y + 9, {
        width: cell.width - 16,
        lineBreak: false,
      });
    doc
      .font(fonts.bold)
      .fontSize(8.5)
      .fillColor(COLORS.ink)
      .text(cell.value, cellX + 10, row2Y + 21, {
        width: cell.width - 16,
        lineBreak: false,
        ellipsis: true,
      });
    cellX += cell.width;
  });

  doc.y = metaY + metaHeight + 16;

  // =========================================================================
  // 3. TWO-COLUMN: 1. ATTENDANCE & 2. AGENDA
  // =========================================================================
  const colGap = 20;
  const halfWidth = (contentWidth - colGap) / 2;
  const rightColX = PAGE_MARGINS.left + halfWidth + colGap;

  const presentNames =
    attendees && attendees.length > 0 ? attendees.map((a) => a.name).join(", ") : "None recorded";
  const agendaItems = parseAgendaItems(meeting.agenda);

  doc.font(fonts.regular).fontSize(9.2);
  const attHeight =
    18 +
    doc.heightOfString(`Present: ${presentNames}`, { width: halfWidth }) +
    4 +
    doc.heightOfString("Absent / apologies: None recorded", { width: halfWidth });
  const agendaHeight =
    18 +
    (agendaItems.length > 0
      ? agendaItems.reduce(
          (sum, item, idx) =>
            sum + doc.heightOfString(`${idx + 1}. ${item}`, { width: halfWidth }) + 3,
          0
        )
      : 16);
  const twoColBlockHeight = Math.max(attHeight, agendaHeight);

  ensureSpace(doc, twoColBlockHeight + 8);
  const sec12Y = doc.y;

  drawSectionLabel(doc, fonts, "1. ATTENDANCE", PAGE_MARGINS.left, sec12Y);
  doc.y = sec12Y + 16;
  doc
    .font(fonts.bold)
    .fontSize(9.2)
    .fillColor(COLORS.ink)
    .text("Present: ", PAGE_MARGINS.left, doc.y, { continued: true, width: halfWidth });
  doc.font(fonts.regular).fillColor(COLORS.body).text(presentNames, { width: halfWidth });

  doc
    .font(fonts.bold)
    .fontSize(9.2)
    .fillColor(COLORS.ink)
    .text("Absent / apologies: ", PAGE_MARGINS.left, doc.y + 4, { continued: true, width: halfWidth });
  doc.font(fonts.regular).fillColor(COLORS.muted).text("None recorded", { width: halfWidth });
  const leftEnd = doc.y;

  drawSectionLabel(doc, fonts, "2. AGENDA", rightColX, sec12Y);
  doc.y = sec12Y + 16;
  if (agendaItems.length === 0) {
    doc
      .font(fonts.regular)
      .fontSize(9.2)
      .fillColor(COLORS.muted)
      .text("No agenda recorded.", rightColX, doc.y, { width: halfWidth });
  } else {
    agendaItems.forEach((item, idx) => {
      doc
        .font(fonts.regular)
        .fontSize(9.2)
        .fillColor(COLORS.body)
        .text(`${idx + 1}. ${item}`, rightColX, doc.y, { width: halfWidth, lineGap: 1.5 });
      doc.y += 2;
    });
  }

  doc.y = Math.max(leftEnd, doc.y) + 16;

  // =========================================================================
  // 4. DISCUSSION & DECISIONS
  // =========================================================================
  ensureSpace(doc, 46);
  drawSectionLabel(doc, fonts, "3. DISCUSSION & DECISIONS", PAGE_MARGINS.left, doc.y);
  doc.y += 16;

  // 3.1 Summary
  const summaryText = insights?.summary?.trim() || "No summary available.";
  doc.font(fonts.regular).fontSize(9.2);
  const summaryHeight = doc.heightOfString(`3.1 Summary. ${summaryText}`, {
    width: contentWidth,
    lineGap: 2,
  });
  ensureSpace(doc, Math.min(summaryHeight + 6, 80));
  doc
    .font(fonts.bold)
    .fontSize(9.2)
    .fillColor(COLORS.ink)
    .text("3.1 Summary. ", PAGE_MARGINS.left, doc.y, { continued: true, width: contentWidth });
  doc
    .font(fonts.regular)
    .fillColor(COLORS.body)
    .text(summaryText, { width: contentWidth, lineGap: 2 });
  doc.y += 7;

  // 3.2 Key Highlights
  const highlights = insights?.highlights || [];
  if (highlights.length > 0) {
    ensureSpace(doc, 28);
    doc
      .font(fonts.bold)
      .fontSize(9.2)
      .fillColor(COLORS.ink)
      .text("3.2 Key highlights.", PAGE_MARGINS.left, doc.y, { width: contentWidth });
    doc.y += 3;
    for (const h of highlights) {
      doc.font(fonts.regular).fontSize(9.2);
      const hHeight = doc.heightOfString(`• ${h.text}`, { width: contentWidth - 10, lineGap: 1.5 });
      ensureSpace(doc, hHeight + 4);
      doc
        .font(fonts.regular)
        .fontSize(9.2)
        .fillColor(COLORS.body)
        .text(`• ${h.text}`, PAGE_MARGINS.left + 8, doc.y, {
          width: contentWidth - 10,
          lineGap: 1.5,
        });
      doc.y += 2;
    }
    doc.y += 5;
  }

  // 3.3 Decisions
  const decisions = (insights?.decisions || []).filter((d) => d.status !== "rejected");
  const decisionSecNumber = highlights.length > 0 ? "3.3" : "3.2";
  ensureSpace(doc, 32);

  const decHeaderY = doc.y;
  const decHeadingText = `${decisionSecNumber} Decisions`;
  doc
    .font(fonts.bold)
    .fontSize(9.2)
    .fillColor(COLORS.ink)
    .text(decHeadingText, PAGE_MARGINS.left, decHeaderY, { lineBreak: false });

  const allConfirmed =
    decisions.length > 0 && decisions.every((d) => d.status === "confirmed");
  const decPillText = allConfirmed || isApproved ? "CONFIRMED" : "DRAFT";
  drawPill(doc, fonts, {
    text: decPillText,
    x: PAGE_MARGINS.left + doc.font(fonts.bold).fontSize(9.2).widthOfString(decHeadingText) + 8,
    y: decHeaderY - 1,
    height: 14,
    fontSize: 6.5,
    bg: allConfirmed || isApproved ? COLORS.approvedBg : COLORS.draftBg,
    fg: allConfirmed || isApproved ? COLORS.approvedFg : COLORS.draftFg,
  });

  doc.y = decHeaderY + 17;

  if (decisions.length === 0) {
    doc
      .font(fonts.regular)
      .fontSize(9.2)
      .fillColor(COLORS.muted)
      .text("No confirmed decisions.", PAGE_MARGINS.left, doc.y, { width: contentWidth });
    doc.y += 4;
  } else {
    decisions.forEach((d, idx) => {
      const lineText = `D${idx + 1} · ${d.text}`;
      doc.font(fonts.regular).fontSize(9.2);
      let blockH = doc.heightOfString(lineText, { width: contentWidth - 4, lineGap: 1.5 });
      const hasEvidence = d.evidence?.length && template.showEvidence !== false;
      const evText = hasEvidence
        ? `Evidence (${d.evidence[0].segId}): "${d.evidence[0].quote}"`
        : "";
      if (hasEvidence) {
        doc.font(fonts.regular).fontSize(8);
        blockH += doc.heightOfString(evText, { width: contentWidth - 18 }) + 2;
      }

      ensureSpace(doc, blockH + 5);
      doc
        .font(fonts.regular)
        .fontSize(9.2)
        .fillColor(COLORS.body)
        .text(lineText, PAGE_MARGINS.left, doc.y, {
          width: contentWidth - 4,
          lineGap: 1.5,
        });
      if (hasEvidence) {
        doc
          .font(fonts.regular)
          .fontSize(8)
          .fillColor(COLORS.teal)
          .text(evText, PAGE_MARGINS.left + 14, doc.y + 1, {
            width: contentWidth - 18,
          });
      }
      doc.y += 4;
    });
  }

  doc.y += 12;

  // =========================================================================
  // 5. ACTION ITEMS TABLE
  // =========================================================================
  const actionItems = (insights?.actionItems || []).filter((a) => a.status !== "rejected");
  const tableCols = [
    { key: "idx", label: "#", width: 24 },
    { key: "action", label: "ACTION", width: contentWidth - 24 - 92 - 78 - 58 - 56 },
    { key: "owner", label: "OWNER", width: 92 },
    { key: "due", label: "DUE", width: 78 },
    { key: "priority", label: "PRIORITY", width: 58 },
    { key: "status", label: "STATUS", width: 56 },
  ];

  ensureSpace(doc, 60);
  drawSectionLabel(doc, fonts, "4. ACTION ITEMS", PAGE_MARGINS.left, doc.y);
  doc.y += 16;

  if (actionItems.length === 0) {
    doc
      .font(fonts.regular)
      .fontSize(9.2)
      .fillColor(COLORS.muted)
      .text("No action items.", PAGE_MARGINS.left, doc.y, { width: contentWidth });
    doc.y += 14;
  } else {
    doc.y = drawActionTableHeader(doc, fonts, tableCols, PAGE_MARGINS.left, doc.y, contentWidth);

    actionItems.forEach((a, idx) => {
      const owner = a.owner?.name || a.ownerNameRaw || "Unassigned";
      const due = formatDueDate(a.dueDate, timezone);
      const priority = String(a.priority || "medium").toLowerCase();
      const priorityLabel = priority.charAt(0).toUpperCase() + priority.slice(1);
      const taskInfo = a._id ? taskByActionItemId[String(a._id)] : null;
      const statusLabel = formatTaskStatusLabel(taskInfo, a.status);

      const actionTitle = taskInfo?.code ? `${taskInfo.code} · ${a.title}` : a.title;
      const hasEvidence = a.evidence?.length && template.showEvidence !== false;
      const evLabel = hasEvidence ? `Ref ${a.evidence[0].segId}: "${a.evidence[0].quote}"` : "";

      doc.font(fonts.regular).fontSize(9);
      const titleH = doc.heightOfString(actionTitle || "—", {
        width: tableCols[1].width - 10,
        lineGap: 1.5,
      });
      let evH = 0;
      if (hasEvidence) {
        doc.font(fonts.regular).fontSize(7.5);
        evH = doc.heightOfString(evLabel, { width: tableCols[1].width - 10 }) + 2;
      }

      const rowHeight = Math.max(titleH + evH, 16) + 14;

      if (doc.y + rowHeight > bodyBottom(doc)) {
        doc.addPage();
        doc.y = PAGE_MARGINS.top;
        drawSectionLabel(doc, fonts, "4. ACTION ITEMS (CONTINUED)", PAGE_MARGINS.left, doc.y);
        doc.y += 16;
        doc.y = drawActionTableHeader(doc, fonts, tableCols, PAGE_MARGINS.left, doc.y, contentWidth);
      }

      const rowTop = doc.y;
      const midY = rowTop + Math.max(0, (rowHeight - 14 - 12) / 2);
      let x = PAGE_MARGINS.left;

      // #
      doc
        .font(fonts.regular)
        .fontSize(8.8)
        .fillColor(COLORS.muted)
        .text(String(idx + 1), x, midY, { width: tableCols[0].width - 4, lineBreak: false });
      x += tableCols[0].width;

      // ACTION + optional evidence ref
      doc
        .font(fonts.regular)
        .fontSize(9)
        .fillColor(COLORS.body)
        .text(actionTitle || "—", x, rowTop, {
          width: tableCols[1].width - 10,
          lineGap: 1.5,
        });
      if (hasEvidence) {
        doc
          .font(fonts.regular)
          .fontSize(7.5)
          .fillColor(COLORS.teal)
          .text(evLabel, x, rowTop + titleH + 2, {
            width: tableCols[1].width - 10,
          });
      }
      x += tableCols[1].width;

      // OWNER
      doc
        .font(fonts.regular)
        .fontSize(8.8)
        .fillColor(COLORS.body)
        .text(owner, x, midY, {
          width: tableCols[2].width - 8,
          lineBreak: false,
          ellipsis: true,
        });
      x += tableCols[2].width;

      // DUE
      doc
        .font(fonts.regular)
        .fontSize(8.8)
        .fillColor(COLORS.body)
        .text(due, x, midY, {
          width: tableCols[3].width - 8,
          lineBreak: false,
          ellipsis: true,
        });
      x += tableCols[3].width;

      // PRIORITY PILL
      const prioColors =
        priority === "high"
          ? { bg: COLORS.highBg, fg: COLORS.highFg }
          : priority === "medium"
            ? { bg: COLORS.medBg, fg: COLORS.medFg }
            : { bg: COLORS.lowBg, fg: COLORS.lowFg };
      drawPill(doc, fonts, {
        text: priorityLabel,
        x,
        y: midY - 1,
        width: 46,
        height: 15,
        fontSize: 7.2,
        bg: prioColors.bg,
        fg: prioColors.fg,
      });
      x += tableCols[4].width;

      // STATUS
      doc
        .font(fonts.regular)
        .fontSize(8.8)
        .fillColor(COLORS.body)
        .text(statusLabel, x, midY, {
          width: tableCols[5].width,
          lineBreak: false,
          ellipsis: true,
        });

      const lineY = rowTop + rowHeight - 7;
      doc
        .moveTo(PAGE_MARGINS.left, lineY)
        .lineTo(PAGE_MARGINS.left + contentWidth, lineY)
        .strokeColor(COLORS.border)
        .lineWidth(0.6)
        .stroke();

      doc.y = lineY + 7;
    });
  }

  doc.y += 12;

  // =========================================================================
  // 6. TWO-COLUMN: 5. OPEN ITEMS & 6. NEXT MEETING
  // =========================================================================
  const openQuestions = insights?.openQuestions || [];
  const nextMeetingText = isApproved
    ? `Minutes approved${approval.name ? ` by ${approval.name}` : ""}${
        approval.at ? ` on ${formatDate(approval.at, timezone)}` : ""
      }. Follow-up sync to be scheduled by the project lead.`
    : "Minutes are awaiting manager approval. Follow-up sync will be scheduled once approved.";

  doc.font(fonts.regular).fontSize(9.2);
  const openH =
    18 +
    (openQuestions.length > 0
      ? openQuestions.reduce(
          (sum, q) => sum + doc.heightOfString(`• ${q.text}`, { width: halfWidth }) + 3,
          0
        )
      : 16);
  const nextH = 18 + doc.heightOfString(nextMeetingText, { width: halfWidth, lineGap: 1.5 });
  const sec56Height = Math.max(openH, nextH);

  ensureSpace(doc, sec56Height + 8);
  const sec56Y = doc.y;

  drawSectionLabel(doc, fonts, "5. OPEN ITEMS", PAGE_MARGINS.left, sec56Y);
  doc.y = sec56Y + 16;
  if (openQuestions.length === 0) {
    doc
      .font(fonts.regular)
      .fontSize(9.2)
      .fillColor(COLORS.muted)
      .text("No open items recorded.", PAGE_MARGINS.left, doc.y, { width: halfWidth });
  } else {
    for (const q of openQuestions) {
      doc
        .font(fonts.regular)
        .fontSize(9.2)
        .fillColor(COLORS.body)
        .text(`• ${q.text}`, PAGE_MARGINS.left, doc.y, { width: halfWidth, lineGap: 1.5 });
      doc.y += 3;
    }
  }
  const openEnd = doc.y;

  drawSectionLabel(doc, fonts, "6. NEXT MEETING", rightColX, sec56Y);
  doc.y = sec56Y + 16;
  doc
    .font(fonts.regular)
    .fontSize(9.2)
    .fillColor(COLORS.body)
    .text(nextMeetingText, rightColX, doc.y, { width: halfWidth, lineGap: 1.5 });

  doc.y = Math.max(openEnd, doc.y);

  // =========================================================================
  // 7. STATIC HEADER & FOOTER STAMPED ON EVERY PAGE
  // =========================================================================
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    drawPageChrome(doc, fonts, {
      pageIndex: i,
      totalPages: range.count,
      company,
      meeting,
      headerImgBuf,
      footerImgBuf,
      companyLogoBuf,
      timezone,
      isApproved,
    });
  }

  doc.end();
}

export { streamMomPdf };
export default { streamMomPdf };
