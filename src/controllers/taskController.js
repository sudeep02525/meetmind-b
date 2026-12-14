import taskService from "../services/taskService.js";
import { sendSuccess, sendPaginated } from "../utils/apiResponse.js";

async function listTasks(req, res) {
  const { items, meta } = await taskService.listTasks({
    user: req.user,
    query: req.query,
  });
  return sendPaginated(res, "Tasks fetched.", items, meta);
}

async function createTask(req, res) {
  const data = await taskService.createTask({
    project: req.project,
    projectRole: req.projectRole,
    user: req.user,
    body: req.body,
  });
  return sendSuccess(res, 201, "Task created.", data);
}

async function getTask(req, res) {
  const data = await taskService.getTaskDetail({
    taskId: req.params.taskId,
    user: req.user,
  });
  return sendSuccess(res, 200, "Task fetched.", data);
}

async function updateTask(req, res) {
  const data = await taskService.updateTask({
    taskId: req.params.taskId,
    user: req.user,
    updates: req.body,
  });
  return sendSuccess(res, 200, "Task updated.", data);
}

async function patchTaskStatus(req, res) {
  const data = await taskService.patchTaskStatus({
    taskId: req.params.taskId,
    user: req.user,
    status: req.body.status,
  });
  return sendSuccess(res, 200, "Task status updated.", data);
}

async function deleteTask(req, res) {
  const data = await taskService.deleteTask({
    taskId: req.params.taskId,
    user: req.user,
  });
  return sendSuccess(res, 200, "Task deleted.", data);
}

async function getTaskSummary(req, res) {
  const data = await taskService.getTaskSummary({ user: req.user });
  return sendSuccess(res, 200, "Task summary fetched.", data);
}

async function addComment(req, res) {
  const data = await taskService.addComment({
    taskId: req.params.taskId,
    user: req.user,
    body: req.body,
  });
  return sendSuccess(res, 201, "Comment added.", data);
}

export {
  addComment,
  listTasks,
  createTask,
  getTask,
  updateTask,
  patchTaskStatus,
  deleteTask,
  getTaskSummary,
};
export default {
  addComment,
  listTasks,
  createTask,
  getTask,
  updateTask,
  patchTaskStatus,
  deleteTask,
  getTaskSummary,
};
