const fs = require("fs");
const path = require("path");
const bcrypt = require("bcryptjs");
const { execFile } = require("child_process");
const { promisify } = require("util");
const { env } = require("../config/env");
const { connectDB, disconnectDB } = require("../db/connect");
const {
  Company,
  User,
  Project,
  ProjectMember,
  Meeting,
  Transcript,
  Insight,
  Task,
  Notification,
} = require("../models");
const {
  USER_ROLES,
  USER_STATUSES,
  PROJECT_ROLES,
  MEETING_STATUSES,
  DECISION_STATUSES,
  ACTION_ITEM_STATUSES,
  TASK_STATUSES,
  TASK_PRIORITIES,
  NOTIFICATION_TYPES,
} = require("../constants/enums");

const execFileAsync = promisify(execFile);

async function ensureSampleAudio(targetPath) {
  await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
  try {
    await execFileAsync("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=12",
      "-ar",
      "16000",
      "-ac",
      "1",
      targetPath,
    ]);
    return fs.statSync(targetPath).size;
  } catch {
    // Minimal 1-second silent PCM WAV fallback if ffmpeg isn't in PATH
    const sampleRate = 16000;
    const dataSize = sampleRate * 2;
    const buffer = Buffer.alloc(44 + dataSize);
    buffer.write("RIFF", 0);
    buffer.writeUInt32LE(36 + dataSize, 4);
    buffer.write("WAVE", 8);
    buffer.write("fmt ", 12);
    buffer.writeUInt32LE(16, 16);
    buffer.writeUInt16LE(1, 20);
    buffer.writeUInt16LE(1, 22);
    buffer.writeUInt32LE(sampleRate, 24);
    buffer.writeUInt32LE(sampleRate * 2, 28);
    buffer.writeUInt16LE(2, 32);
    buffer.writeUInt16LE(16, 34);
    buffer.write("data", 36);
    buffer.writeUInt32LE(dataSize, 40);
    await fs.promises.writeFile(targetPath, buffer);
    return buffer.length;
  }
}

async function seedDemo() {
  await connectDB(env.mongodbUri);

  // Clean existing demo company if present
  const existingCompany = await Company.findOne({ slug: "abc-technologies" });
  if (existingCompany) {
    const cid = existingCompany._id;
    await Promise.all([
      Notification.deleteMany({ companyId: cid }),
      Task.deleteMany({ companyId: cid }),
      Insight.deleteMany({ companyId: cid }),
      Transcript.deleteMany({ companyId: cid }),
      Meeting.deleteMany({ companyId: cid }),
      ProjectMember.deleteMany({}),
      Project.deleteMany({ companyId: cid }),
      User.deleteMany({ companyId: cid }),
      Company.deleteOne({ _id: cid }),
    ]);
  }

  const passwordHash = await bcrypt.hash("Demo@1234", 10);

  const company = await Company.create({
    name: "ABC Technologies",
    slug: "abc-technologies",
    timezone: "Asia/Kolkata",
  });

  const [admin, pm, riya, aman, kabir] = await User.create([
    {
      companyId: company._id,
      name: "Sudeep Deshmukh",
      email: "admin@abctech.in",
      passwordHash,
      role: USER_ROLES.COMPANY_ADMIN,
      status: USER_STATUSES.ACTIVE,
      lastLoginAt: new Date(),
    },
    {
      companyId: company._id,
      name: "Ananya Kulkarni",
      email: "ananya@abctech.in",
      passwordHash,
      role: USER_ROLES.MEMBER,
      status: USER_STATUSES.ACTIVE,
    },
    {
      companyId: company._id,
      name: "Riya Sharma",
      email: "riya@abctech.in",
      passwordHash,
      role: USER_ROLES.MEMBER,
      status: USER_STATUSES.ACTIVE,
    },
    {
      companyId: company._id,
      name: "Aman Verma",
      email: "aman@abctech.in",
      passwordHash,
      role: USER_ROLES.MEMBER,
      status: USER_STATUSES.ACTIVE,
    },
    {
      companyId: company._id,
      name: "Kabir Patel",
      email: "kabir@abctech.in",
      passwordHash,
      role: USER_ROLES.MEMBER,
      status: USER_STATUSES.ACTIVE,
    },
  ]);

  company.createdBy = admin._id;
  await company.save();

  const webProject = await Project.create({
    companyId: company._id,
    name: "Website Development",
    key: "WEB",
    description: "Company marketing site, customer portal login, and launch readiness.",
    taskCounter: 3,
    createdBy: admin._id,
  });

  await ProjectMember.create([
    { projectId: webProject._id, userId: admin._id, role: PROJECT_ROLES.MANAGER, addedBy: admin._id },
    { projectId: webProject._id, userId: pm._id, role: PROJECT_ROLES.MANAGER, addedBy: admin._id },
    { projectId: webProject._id, userId: riya._id, role: PROJECT_ROLES.MEMBER, addedBy: admin._id },
    { projectId: webProject._id, userId: aman._id, role: PROJECT_ROLES.MEMBER, addedBy: admin._id },
    { projectId: webProject._id, userId: kabir._id, role: PROJECT_ROLES.MEMBER, addedBy: admin._id },
  ]);

  const sampleAudioPath = path.join(env.uploadDir, "seed-sprint-sync.wav");
  const sampleSize = await ensureSampleAudio(sampleAudioPath);

  const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  const wednesdayDue = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  const thursdayDue = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
  const yesterdayOverdue = new Date(Date.now() - 24 * 60 * 60 * 1000);

  // 1. Approved Meeting
  const approvedMeeting = await Meeting.create({
    companyId: company._id,
    projectId: webProject._id,
    title: "Sprint 14 Website Sync",
    agenda: "Login flow sign-off, QA readiness, and Friday launch check",
    meetingDate: twoDaysAgo,
    durationSec: 12,
    status: MEETING_STATUSES.APPROVED,
    stageMessage: "Approved",
    progress: 100,
    audio: {
      key: sampleAudioPath,
      url: "",
      mimeType: "audio/wav",
      sizeBytes: sampleSize,
      originalName: "sprint-14-sync.wav",
    },
    languageDetected: "hi-IN",
    transcriptReady: true,
    insightsReady: true,
    createdBy: pm._id,
    reviewedBy: pm._id,
    approvedBy: admin._id,
    approvedAt: new Date(Date.now() - 36 * 60 * 60 * 1000),
    consentAccepted: true,
  });
  approvedMeeting.audio.url = `/api/v1/meetings/${approvedMeeting._id}/audio`;
  await approvedMeeting.save();

  const segments1 = [
    {
      segId: "s0",
      index: 0,
      startMs: 0,
      endMs: 3200,
      speaker: "SPEAKER_00",
      text: "Chalo start karte hain. Website Development sprint sync ka main agenda login aur QA hai.",
    },
    {
      segId: "s1",
      index: 1,
      startMs: 3500,
      endMs: 7400,
      speaker: "SPEAKER_01",
      text: "Login page almost complete hai, Riya Wednesday tak finish karegi.",
    },
    {
      segId: "s2",
      index: 2,
      startMs: 7600,
      endMs: 10500,
      speaker: "SPEAKER_00",
      text: "Uske baad Aman Thursday ko regression testing start karega.",
    },
    {
      segId: "s3",
      index: 3,
      startMs: 10600,
      endMs: 12000,
      speaker: "SPEAKER_01",
      text: "Friday launch confirm nahi hai, staging check ke baad decide karenge.",
    },
  ];

  await Transcript.create({
    meetingId: approvedMeeting._id,
    companyId: company._id,
    language: "hi-IN",
    speakers: { SPEAKER_00: "Ananya Kulkarni", SPEAKER_01: "Riya Sharma" },
    segments: segments1,
    fullText: segments1.map((s) => s.text).join(" "),
    provider: "seed",
  });

  const insight1 = await Insight.create({
    meetingId: approvedMeeting._id,
    companyId: company._id,
    version: 2,
    summary:
      "The team reviewed website login page progress and QA sequencing. Riya committed to finishing the login page by Wednesday, after which Aman will begin regression testing on Thursday. The Friday production launch remains tentative pending staging checks.",
    highlights: [
      {
        text: "Login page implementation is nearly complete.",
        evidence: [{ segId: "s1", quote: segments1[1].text, startMs: 3500, speaker: "SPEAKER_01" }],
      },
    ],
    decisions: [
      {
        text: "Riya will finish the login page by Wednesday.",
        status: DECISION_STATUSES.CONFIRMED,
        confidence: 0.92,
        evidence: [{ segId: "s1", quote: segments1[1].text, startMs: 3500, speaker: "SPEAKER_01" }],
      },
      {
        text: "Aman will start regression testing on Thursday after login completion.",
        status: DECISION_STATUSES.CONFIRMED,
        confidence: 0.89,
        evidence: [{ segId: "s2", quote: segments1[2].text, startMs: 7600, speaker: "SPEAKER_00" }],
      },
    ],
    openQuestions: [
      {
        text: "Is the Friday production launch confirmed?",
        status: DECISION_STATUSES.DRAFT,
        evidence: [{ segId: "s3", quote: segments1[3].text, startMs: 10600, speaker: "SPEAKER_01" }],
      },
    ],
    actionItems: [
      {
        title: "Complete login page implementation",
        description: "Finalize responsive validation and hand off to QA.",
        ownerUserId: riya._id,
        ownerNameRaw: "Riya",
        dueDate: wednesdayDue,
        priority: TASK_PRIORITIES.HIGH,
        status: ACTION_ITEM_STATUSES.APPROVED,
        confidence: 0.92,
        evidence: [{ segId: "s1", quote: segments1[1].text, startMs: 3500, speaker: "SPEAKER_01" }],
      },
      {
        title: "Run regression testing on staging",
        description: "Verify auth and dashboard flows once login page merges.",
        ownerUserId: aman._id,
        ownerNameRaw: "Aman",
        dueDate: thursdayDue,
        priority: TASK_PRIORITIES.HIGH,
        status: ACTION_ITEM_STATUSES.APPROVED,
        confidence: 0.88,
        evidence: [{ segId: "s2", quote: segments1[2].text, startMs: 7600, speaker: "SPEAKER_00" }],
      },
    ],
    model: "sarvam-105b",
    editedBy: admin._id,
    editedAt: new Date(),
  });

  await Task.create([
    {
      code: "WEB-1",
      companyId: company._id,
      projectId: webProject._id,
      meetingId: approvedMeeting._id,
      actionItemId: insight1.actionItems[0]._id,
      title: "Complete login page implementation",
      description: "Finalize responsive validation and hand off to QA.",
      assigneeId: riya._id,
      createdBy: admin._id,
      dueDate: wednesdayDue,
      priority: TASK_PRIORITIES.HIGH,
      status: TASK_STATUSES.IN_PROGRESS,
      evidence: insight1.actionItems[0].evidence,
    },
    {
      code: "WEB-2",
      companyId: company._id,
      projectId: webProject._id,
      meetingId: approvedMeeting._id,
      actionItemId: insight1.actionItems[1]._id,
      title: "Run regression testing on staging",
      description: "Verify auth and dashboard flows once login page merges.",
      assigneeId: aman._id,
      createdBy: admin._id,
      dueDate: thursdayDue,
      priority: TASK_PRIORITIES.HIGH,
      status: TASK_STATUSES.TODO,
      evidence: insight1.actionItems[1].evidence,
    },
    {
      code: "WEB-3",
      companyId: company._id,
      projectId: webProject._id,
      title: "Optimize hero image bundle for landing page",
      description: "Compress PNG assets and verify LCP under 1.8s.",
      assigneeId: kabir._id,
      createdBy: pm._id,
      dueDate: yesterdayOverdue,
      priority: TASK_PRIORITIES.MEDIUM,
      status: TASK_STATUSES.TODO,
    },
  ]);

  // 2. Draft Ready Meeting (ready for live review demo)
  const draftMeeting = await Meeting.create({
    companyId: company._id,
    projectId: webProject._id,
    title: "Checkout & Payment Gateway Review",
    agenda: "Razorpay webhook retry logic and invoice PDF check",
    meetingDate: new Date(),
    durationSec: 12,
    status: MEETING_STATUSES.DRAFT_READY,
    stageMessage: "Draft ready for review",
    progress: 100,
    audio: {
      key: sampleAudioPath,
      url: "",
      mimeType: "audio/wav",
      sizeBytes: sampleSize,
      originalName: "checkout-review.wav",
    },
    languageDetected: "hi-IN",
    transcriptReady: true,
    insightsReady: true,
    createdBy: pm._id,
    consentAccepted: true,
  });
  draftMeeting.audio.url = `/api/v1/meetings/${draftMeeting._id}/audio`;
  await draftMeeting.save();

  const segments2 = [
    {
      segId: "s0",
      index: 0,
      startMs: 0,
      endMs: 4200,
      speaker: "SPEAKER_00",
      text: "Kabir webhook signature verification kal sham tak complete kar lega.",
    },
    {
      segId: "s1",
      index: 1,
      startMs: 4500,
      endMs: 8500,
      speaker: "SPEAKER_01",
      text: "Invoice PDF branding ke liye client logo abhi finalize nahi hua hai.",
    },
  ];

  await Transcript.create({
    meetingId: draftMeeting._id,
    companyId: company._id,
    language: "hi-IN",
    speakers: { SPEAKER_00: "Ananya Kulkarni", SPEAKER_01: "Kabir Patel" },
    segments: segments2,
    fullText: segments2.map((s) => s.text).join(" "),
    provider: "seed",
  });

  await Insight.create({
    meetingId: draftMeeting._id,
    companyId: company._id,
    version: 1,
    summary:
      "The team discussed payment webhook verification and invoice PDF branding. Kabir will complete webhook signature verification by tomorrow evening, while the client logo for invoice PDFs remains unresolved.",
    highlights: [
      {
        text: "Webhook signature verification is scheduled for completion tomorrow evening.",
        evidence: [{ segId: "s0", quote: segments2[0].text, startMs: 0, speaker: "SPEAKER_00" }],
      },
    ],
    decisions: [
      {
        text: "Kabir will finish webhook signature verification by tomorrow evening.",
        status: DECISION_STATUSES.DRAFT,
        confidence: 0.87,
        evidence: [{ segId: "s0", quote: segments2[0].text, startMs: 0, speaker: "SPEAKER_00" }],
      },
    ],
    openQuestions: [
      {
        text: "Which final client logo should be used for invoice PDF branding?",
        status: DECISION_STATUSES.DRAFT,
        evidence: [{ segId: "s1", quote: segments2[1].text, startMs: 4500, speaker: "SPEAKER_01" }],
      },
    ],
    actionItems: [
      {
        title: "Complete Razorpay webhook signature verification",
        description: "",
        ownerUserId: kabir._id,
        ownerNameRaw: "Kabir",
        dueDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
        priority: TASK_PRIORITIES.HIGH,
        status: ACTION_ITEM_STATUSES.DRAFT,
        confidence: 0.87,
        evidence: [{ segId: "s0", quote: segments2[0].text, startMs: 0, speaker: "SPEAKER_00" }],
      },
    ],
    model: "sarvam-105b",
  });

  await Notification.create([
    {
      companyId: company._id,
      userId: admin._id,
      type: NOTIFICATION_TYPES.MEETING_READY_FOR_REVIEW,
      title: `Minutes ready: ${draftMeeting.title}`,
      body: "AI extraction finished. Review and approve the draft minutes.",
      link: `/meetings/${draftMeeting._id}/review`,
    },
    {
      companyId: company._id,
      userId: riya._id,
      type: NOTIFICATION_TYPES.TASK_ASSIGNED,
      title: "New task WEB-1: Complete login page implementation",
      body: 'Assigned from meeting "Sprint 14 Website Sync".',
      link: `/projects/${webProject._id}/tasks`,
    },
    {
      companyId: company._id,
      userId: aman._id,
      type: NOTIFICATION_TYPES.TASK_ASSIGNED,
      title: "New task WEB-2: Run regression testing on staging",
      body: 'Assigned from meeting "Sprint 14 Website Sync".',
      link: `/projects/${webProject._id}/tasks`,
    },
  ]);

  console.log("[Seed] Demo workspace created:");
  console.log("  Company: ABC Technologies (WEB)");
  console.log("  Admin:   admin@abctech.in / Demo@1234");
  console.log("  PM:      ananya@abctech.in / Demo@1234");
  console.log("  Members: riya@abctech.in, aman@abctech.in, kabir@abctech.in / Demo@1234");

  await disconnectDB();
}

seedDemo().catch(async (err) => {
  console.error("[SeedError]", err);
  await disconnectDB().catch(() => {});
  process.exit(1);
});
