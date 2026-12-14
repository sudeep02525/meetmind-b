import { Meeting } from "../models/Meeting.js";
import { Insight } from "../models/Insight.js";
import { Task } from "../models/Task.js";
import { ProjectMember } from "../models/ProjectMember.js";
import { User } from "../models/User.js";
import { TASK_STATUSES, MEETING_STATUSES } from "../constants/enums.js";

/**
 * Project report: the numbers a manager is asked for in a review —
 * what was decided, what is still open, what is late, and who is carrying it.
 * One aggregation per collection, never a query inside a loop.
 */

function startOfToday() {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return now;
}

async function projectReport({ project }) {
  const projectId = project._id;
  const today = startOfToday();

  const [meetings, tasks, members, insights] = await Promise.all([
    Meeting.find({ projectId })
      .select("title status meetingDate durationSec approvedAt createdAt")
      .sort({ meetingDate: -1 })
      .limit(50)
      .lean(),
    Task.find({ projectId })
      .select("title code status priority dueDate assigneeId meetingId completedAt")
      .lean(),
    ProjectMember.find({ projectId }).populate("userId", "name email").lean(),
    Insight.find({ meetingId: { $in: [] } }) // placeholder, replaced below
      .select("meetingId")
      .lean()
      .catch(() => []),
  ]);

  const meetingIds = meetings.map((meeting) => meeting._id);
  const meetingInsights = meetingIds.length
    ? await Insight.find({ meetingId: { $in: meetingIds } })
        .select("meetingId decisions openQuestions actionItems summary")
        .lean()
    : [];

  const insightByMeeting = new Map(
    meetingInsights.map((insight) => [String(insight.meetingId), insight])
  );

  const approvedMeetings = meetings.filter(
    (meeting) => meeting.status === MEETING_STATUSES.APPROVED
  );

  const byStatus = {
    [TASK_STATUSES.TODO]: 0,
    [TASK_STATUSES.IN_PROGRESS]: 0,
    [TASK_STATUSES.BLOCKED]: 0,
    [TASK_STATUSES.DONE]: 0,
  };
  let overdue = 0;
  let dueThisWeek = 0;
  const weekAhead = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);

  for (const task of tasks) {
    if (byStatus[task.status] !== undefined) byStatus[task.status] += 1;
    const isOpen = task.status !== TASK_STATUSES.DONE;
    if (isOpen && task.dueDate && new Date(task.dueDate) < today) overdue += 1;
    if (
      isOpen &&
      task.dueDate &&
      new Date(task.dueDate) >= today &&
      new Date(task.dueDate) <= weekAhead
    ) {
      dueThisWeek += 1;
    }
  }

  const perMember = members.map((member) => {
    const mine = tasks.filter(
      (task) => String(task.assigneeId) === String(member.userId?._id)
    );
    const open = mine.filter((task) => task.status !== TASK_STATUSES.DONE);
    return {
      user: {
        _id: member.userId?._id || null,
        name: member.userId?.name || "Removed member",
        email: member.userId?.email || "",
      },
      role: member.role,
      open: open.length,
      done: mine.length - open.length,
      overdue: open.filter((task) => task.dueDate && new Date(task.dueDate) < today).length,
    };
  });

  const decisions = [];
  const openQuestions = [];
  for (const insight of meetingInsights) {
    const meeting = meetings.find((item) => String(item._id) === String(insight.meetingId));
    for (const decision of insight.decisions || []) {
      decisions.push({
        text: decision.text,
        status: decision.status,
        meetingId: String(insight.meetingId),
        meetingTitle: meeting?.title || "",
        meetingDate: meeting?.meetingDate || null,
      });
    }
    for (const question of insight.openQuestions || []) {
      openQuestions.push({
        text: question.text,
        meetingId: String(insight.meetingId),
        meetingTitle: meeting?.title || "",
      });
    }
  }

  return {
    project: {
      _id: project._id,
      name: project.name,
      key: project.key,
      status: project.status,
    },
    totals: {
      meetings: meetings.length,
      approvedMeetings: approvedMeetings.length,
      tasks: tasks.length,
      openTasks: tasks.filter((task) => task.status !== TASK_STATUSES.DONE).length,
      overdueTasks: overdue,
      dueThisWeek,
      members: members.length,
      decisions: decisions.length,
      confirmedDecisions: decisions.filter((decision) => decision.status === "confirmed").length,
      pendingDecisions: decisions.filter((decision) => decision.status === "draft").length,
      openQuestions: openQuestions.length,
    },
    tasksByStatus: byStatus,
    perMember: perMember.sort((a, b) => b.open - a.open),
    recentMeetings: meetings.slice(0, 8).map((meeting) => ({
      _id: meeting._id,
      title: meeting.title,
      status: meeting.status,
      meetingDate: meeting.meetingDate,
      durationSec: meeting.durationSec || 0,
      hasInsights: insightByMeeting.has(String(meeting._id)),
    })),
    decisions: decisions.slice(0, 40),
    openQuestions: openQuestions.slice(0, 20),
    generatedAt: new Date().toISOString(),
  };
}

export { projectReport };
export default { projectReport };
