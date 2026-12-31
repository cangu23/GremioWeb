import { Router } from 'express';
import { Role } from '@gremio-estelar/shared';
import { authenticate } from '../auth/authenticate';
import { authorize } from '../auth/authorize';
import { validateRequest } from '../auth/validateRequest';
import * as CommissionsController from './commissions.controller';
import {
  addWipUpdateSchema,
  adminUpdateArtistSchema,
  createOrderSchema,
  createReviewSchema,
  createServiceSchema,
  updateOrderStatusSchema,
  updateServiceSchema,
  upsertArtistProfileSchema,
} from './commissions.validation';

const router = Router();

// Static & authenticated routes MUST precede /:id params
router.get('/artists', CommissionsController.listArtists);
router.get('/wip-board', CommissionsController.getPublicWipBoard);

router.get('/me/profile', authenticate, CommissionsController.getMyArtistProfile);
router.put('/me/profile', authenticate, validateRequest(upsertArtistProfileSchema), CommissionsController.upsertMyArtistProfile);
router.post('/me/services', authenticate, validateRequest(createServiceSchema), CommissionsController.createService);
router.put('/me/services/:serviceId', authenticate, validateRequest(updateServiceSchema), CommissionsController.updateService);
router.delete('/me/services/:serviceId', authenticate, CommissionsController.deleteService);

router.get('/orders', authenticate, CommissionsController.getMyOrders);
router.post('/orders', authenticate, validateRequest(createOrderSchema), CommissionsController.createOrder);
router.patch('/orders/:orderId/status', authenticate, validateRequest(updateOrderStatusSchema), CommissionsController.updateOrderStatus);
router.post('/orders/:orderId/wip', authenticate, validateRequest(addWipUpdateSchema), CommissionsController.addWipUpdate);
router.post('/orders/:orderId/wip/:wipId/approve', authenticate, CommissionsController.approveWipUpdate);
router.post('/orders/:orderId/review', authenticate, validateRequest(createReviewSchema), CommissionsController.createReview);

router.patch(
  '/admin/artists/:artistId',
  authenticate,
  authorize(Role.ADMIN),
  validateRequest(adminUpdateArtistSchema),
  CommissionsController.adminUpdateArtist
);

router.get('/artists/:id', CommissionsController.getArtistPublicProfile);

export default router;
