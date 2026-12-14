import projectService from "../services/projectService.js";
import { sendSuccess, sendPaginated } from "../utils/apiResponse.js";

async function listProjects(req, res) {
  const { items, meta } = await projectService.listProjects({
    user: req.user,
    query: req.query,
  });
  return sendPaginated(res, "Projects fetched.", items, meta);
}

async function createProject(req, res) {
  const data = await projectService.createProject({
    user: req.user,
    ...req.body,
  });
  return sendSuccess(res, 201, "Project created.", data);
}

async function getProject(req, res) {
  const data = await projectService.getProjectDetail({
    project: req.project,
    projectRole: req.projectRole,
  });
  return sendSuccess(res, 200, "Project fetched.", data);
}

async function updateProject(req, res) {
  const data = await projectService.updateProject({
    projectId: req.project._id,
    companyId: req.user.companyId,
    updates: req.body,
  });
  return sendSuccess(res, 200, "Project updated.", data);
}

async function deleteProject(req, res) {
  const data = await projectService.archiveProject({
    projectId: req.project._id,
    companyId: req.user.companyId,
  });
  return sendSuccess(res, 200, "Project archived.", data);
}

async function getProjectMembers(req, res) {
  const data = await projectService.listProjectMembers({
    projectId: req.project._id,
    companyId: req.user.companyId,
  });
  return sendSuccess(res, 200, "Project members fetched.", data);
}

async function addProjectMember(req, res) {
  const data = await projectService.addProjectMember({
    projectId: req.project._id,
    companyId: req.user.companyId,
    actorId: req.user._id,
    ...req.body,
  });
  return sendSuccess(res, 201, "Member added to project.", data);
}

async function updateProjectMember(req, res) {
  const data = await projectService.updateProjectMemberRole({
    projectId: req.project._id,
    userId: req.params.userId,
    role: req.body.role,
  });
  return sendSuccess(res, 200, "Member role updated.", data);
}

async function removeProjectMember(req, res) {
  const data = await projectService.removeProjectMember({
    projectId: req.project._id,
    companyId: req.user.companyId,
    userId: req.params.userId,
  });
  return sendSuccess(res, 200, "Member removed from project.", data);
}

async function getProjectDashboard(req, res) {
  const data = await projectService.getProjectDashboard({
    projectId: req.project._id,
    companyId: req.user.companyId,
  });
  return sendSuccess(res, 200, "Project dashboard fetched.", data);
}

async function getProjectReport(req, res) {
  const data = await projectService.getProjectReport({ project: req.project });
  return sendSuccess(res, 200, "Project report fetched.", data);
}

export {
  getProjectReport,
  listProjects,
  createProject,
  getProject,
  updateProject,
  deleteProject,
  getProjectMembers,
  addProjectMember,
  updateProjectMember,
  removeProjectMember,
  getProjectDashboard,
};
export default {
  getProjectReport,
  listProjects,
  createProject,
  getProject,
  updateProject,
  deleteProject,
  getProjectMembers,
  addProjectMember,
  updateProjectMember,
  removeProjectMember,
  getProjectDashboard,
};
