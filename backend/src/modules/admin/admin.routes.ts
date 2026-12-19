import { Router, Request, Response, NextFunction } from 'express';
import { Role } from '@gremio-estelar/shared';
import { authenticate } from '../auth/authenticate';
import { authorize } from '../auth/authorize';
import { validateRequest } from '../auth/validateRequest';
import {
  adminQuerySchema,
  updateUserAdminSchema,
  grantPlanSchema,
  revokePlanSchema,
  updateVtuberAdminSchema,
  updateStreamerAdminSchema,
  updateEventAdminSchema,
  updateGuildAdminSchema,
  updatePostAdminSchema,
  updatePostModerationSchema,
  updateCommentAdminSchema,
  updateCommentModerationSchema,
  resolveReportSchema,
} from './admin.validation';
import * as AdminController from './admin.controller';
import * as CodesController from './codes.controller';
import * as RequestsController from './requests.controller';
import * as SettingsController from './settings.controller';
import * as StickersController from './stickers.controller';
import * as PetRequestsController from '../ecosystem/pet-requests.controller';

const router = Router();

// Base authentication and admin-panel authorization (HELPER+ can enter; specific routes gate higher)
router.use(authenticate, authorize(Role.ADMIN, Role.STAFF, Role.MODERATOR, Role.MOD, Role.HELPER));

const adminOnly = authorize(Role.ADMIN);
const modAndAbove = authorize(Role.ADMIN, Role.STAFF, Role.MODERATOR, Role.MOD);

// ========== DASHBOARD (HELPER+) ==========
router.get('/dashboard/stats', validateRequest(adminQuerySchema), AdminController.getDashboardStats);
router.get('/dashboard/activity', validateRequest(adminQuerySchema), AdminController.getRecentActivity);
router.get('/permissions', AdminController.getPermissionsMatrix);

// ========== USERS (Admin Only) ==========
router.get('/users', adminOnly, validateRequest(adminQuerySchema), AdminController.listUsers);
router.patch('/users/:id', adminOnly, validateRequest(updateUserAdminSchema), AdminController.updateUser);
router.delete('/users/:id', adminOnly, AdminController.deleteUser);
router.post('/users/cleanup-profiles', adminOnly, AdminController.cleanupUserProfiles);

// ========== PREMIUM PLAN GRANT / REVOKE (Admin Only) ==========
router.post('/grant-plan', adminOnly, validateRequest(grantPlanSchema), AdminController.grantPlan);
router.post('/revoke-plan', adminOnly, validateRequest(revokePlanSchema), AdminController.revokePlan);

// ========== VTUBERS (Mod+ View, Admin Edit & Delete) ==========
router.get('/vtubers', modAndAbove, validateRequest(adminQuerySchema), AdminController.listVtubers);
router.patch('/vtubers/:id', adminOnly, validateRequest(updateVtuberAdminSchema), AdminController.updateVtuber);
router.delete('/vtubers/:id', adminOnly, AdminController.deleteVtuber);

// ========== STREAMERS (Mod+ View, Admin Edit & Delete) ==========
router.get('/streamers', modAndAbove, validateRequest(adminQuerySchema), AdminController.listStreamers);
router.patch('/streamers/:id', adminOnly, validateRequest(updateStreamerAdminSchema), AdminController.updateStreamer);
router.delete('/streamers/:id', adminOnly, AdminController.deleteStreamer);

// ========== EVENTS (Mod+ View, Admin Edit) ==========
router.get('/events', modAndAbove, validateRequest(adminQuerySchema), AdminController.listEvents);
router.patch('/events/:id', adminOnly, validateRequest(updateEventAdminSchema), AdminController.updateEvent);
router.delete('/events/:id', adminOnly, AdminController.deleteEvent);

// ========== GUILDS (Mod+ View, Admin Edit) ==========
router.get('/guilds', modAndAbove, validateRequest(adminQuerySchema), AdminController.listGuilds);
router.get('/guilds/:id', modAndAbove, validateRequest(adminQuerySchema), AdminController.getGuildDetail);
router.patch('/guilds/:id', adminOnly, validateRequest(updateGuildAdminSchema), AdminController.updateGuild);
router.delete('/guilds/:id', adminOnly, AdminController.deleteGuild);

// ========== POSTS (Moderation — Mod+) ==========
router.get('/posts', modAndAbove, validateRequest(adminQuerySchema), AdminController.listPosts);
// Moderators can only hide/pin posts. Editing the actual content requires ADMIN.
router.patch('/posts/:id', modAndAbove, (req, res, next) => {
  if (req.body.content !== undefined) {
    return adminOnly(req, res, () => {
      validateRequest(updatePostAdminSchema)(req, res, next);
    });
  }
  return validateRequest(updatePostModerationSchema)(req, res, next);
}, AdminController.updatePost);
router.delete('/posts/:id', modAndAbove, AdminController.deletePost);
router.post('/posts/:id/restore', modAndAbove, AdminController.restorePost);

// ========== COMMENTS (Moderation — Mod+) ==========
router.get('/comments', modAndAbove, validateRequest(adminQuerySchema), AdminController.listComments);
// Moderators can only hide comments. Editing comment text requires ADMIN.
router.patch('/comments/:id', modAndAbove, (req, res, next) => {
  if (req.body.content !== undefined) {
    return adminOnly(req, res, () => {
      validateRequest(updateCommentAdminSchema)(req, res, next);
    });
  }
  return validateRequest(updateCommentModerationSchema)(req, res, next);
}, AdminController.updateComment);
router.delete('/comments/:id', modAndAbove, AdminController.deleteComment);

// ========== REPORTS (Moderation — HELPER+) ==========
router.get('/reports', validateRequest(adminQuerySchema), AdminController.listReports);
router.patch('/reports/:id', validateRequest(resolveReportSchema), AdminController.resolveReport);

// ========== INVITATION CODES (Admin Only) ==========
router.post('/codes/generate', adminOnly, CodesController.generateCode);
router.get('/codes', adminOnly, validateRequest(adminQuerySchema), CodesController.listCodes);
router.delete('/codes/:id', adminOnly, CodesController.revokeCode);

// ========== ALL ROLE APPLICATIONS (Mod+ View & Approve; privileged types enforced in service as Admin Only) ==========
router.get('/applications', modAndAbove, validateRequest(adminQuerySchema), RequestsController.listRequests);
router.post('/applications/:id/approve', modAndAbove, RequestsController.approveRequest);
router.post('/applications/:id/reject', modAndAbove, RequestsController.rejectRequest);

// ========== VTUBER REQUESTS (Mod+ View & Approve) ==========
// Forzar el discriminador type para que cada panel solo vea sus solicitudes.
const vtuberRequestFilter = (req: Request, _res: Response, next: NextFunction) => {
  req.query.type = 'VTUBER';
  next();
};
router.get('/vtuber-requests', modAndAbove, vtuberRequestFilter, validateRequest(adminQuerySchema), RequestsController.listRequests);
router.post('/vtuber-requests/:id/approve', modAndAbove, RequestsController.approveRequest);
router.post('/vtuber-requests/:id/reject', modAndAbove, RequestsController.rejectRequest);

// ========== STREAMER REQUESTS (Mod+ View & Approve) ==========
const streamerRequestFilter = (req: Request, _res: Response, next: NextFunction) => {
  req.query.type = 'STREAMER';
  next();
};
router.get('/streamer-requests', modAndAbove, streamerRequestFilter, validateRequest(adminQuerySchema), RequestsController.listRequests);
router.post('/streamer-requests/:id/approve', modAndAbove, RequestsController.approveRequest);
router.post('/streamer-requests/:id/reject', modAndAbove, RequestsController.rejectRequest);

// ========== PET REQUESTS (Mod+ View & Approve) ==========
router.get('/pet-requests', modAndAbove, PetRequestsController.listPetRequestsAdmin);
router.post('/pet-requests/:id/approve', modAndAbove, PetRequestsController.approvePetRequestAdmin);
router.post('/pet-requests/:id/reject', modAndAbove, PetRequestsController.rejectPetRequestAdmin);

// ========== LOGS (Admin Only) ==========
router.get('/logs', adminOnly, validateRequest(adminQuerySchema), AdminController.listLogs);

// ========== CAFE SETTINGS (Admin Only) ==========
router.get('/settings', adminOnly, validateRequest(adminQuerySchema), SettingsController.getAllSettings);
router.patch('/settings', adminOnly, SettingsController.updateSettings);

// ========== STICKERS / EMOJIS (Admin Only) ==========
router.get('/stickers', adminOnly, validateRequest(adminQuerySchema), StickersController.listStickers);
router.post('/stickers', adminOnly, StickersController.createSticker);
router.post('/stickers/batch-delete', adminOnly, StickersController.batchDeleteStickers);
router.delete('/stickers/:id', adminOnly, StickersController.deleteSticker);

export default router;
