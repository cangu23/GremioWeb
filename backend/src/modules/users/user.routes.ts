import { Router } from 'express';
import * as UserController from './user.controller';
import { validateRequest } from '../auth/validateRequest';
import { authenticate, authenticateOptional } from '../auth/authenticate';
import { optionalAuth } from '../auth/optionalAuth';
import { updateUserSchema, updateNoteSchema } from './user.validation';

const router = Router();

// Protected routes
router.get('/me', authenticate, UserController.getMe);
router.patch('/me', authenticate, validateRequest(updateUserSchema), UserController.updateMe);
// Delete my own account (authenticated; staff must contact another admin)
router.delete('/me', authenticate, UserController.deleteMyAccount);

import * as PetController from './pet.controller';

// Note (Instagram-style) — authenticated
router.put('/note', authenticate, validateRequest(updateNoteSchema), UserController.updateNote);

// Pet interaction (Feed pet with streak points/stardust)
router.post('/pet/feed', authenticate, PetController.feedPet);

// Advanced profile stats (NOVA+) — requires auth (debe ir antes de /:id)
router.get('/:id/stats', authenticate, UserController.getProfileStats);

// Public routes
router.get('/newest', UserController.getNewestUsers);
router.get('/search', optionalAuth, UserController.searchUsers);
router.get('/search/mentions', optionalAuth, UserController.searchUsersForMention);
// Roles sensibles (ADMIN, MODERATOR) solo visibles para admins. Roles públicos (VTUBER, MAID) son abiertos.
router.get('/role/:role', optionalAuth, UserController.getUsersByRole);
router.get('/:id', authenticateOptional, UserController.getPublicUser);

export default router;
