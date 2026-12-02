import { Router } from 'express';
import {
  callTokenRequestSchema,
  createGroupPolicySchema,
  messageValidateSchema,
} from '../../../shared/validation/schemas.ts';
import { createCallToken, getCallingStatus, listIceServers } from '../../controllers/callsController.ts';
import { getHealth, getReadiness } from '../../controllers/healthController.ts';
import {
  getChatConfig,
  getGroupPolicies,
  getNotificationPreferencesSchema,
  validateMessagePayload,
} from '../../controllers/messagingController.ts';
import { getCurrentUserContext, invalidateUserCache } from '../../controllers/usersController.ts';
import { requireAuth } from '../../middleware/auth.ts';
import { validateBody } from '../../middleware/errorHandler.ts';
import { createRateLimiter } from '../../middleware/rateLimiter.ts';

export const v1Router = Router();

const standardUserLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 120,
  keyPrefix: 'v1-user',
  keyBy: 'user',
});

const callTokenLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 20,
  keyPrefix: 'v1-call-token',
  keyBy: 'user',
});

// Public health probes
v1Router.get('/health', getHealth);
v1Router.get('/ready', getReadiness);

// Users
v1Router.get('/users/me', requireAuth, standardUserLimiter, getCurrentUserContext);
v1Router.post('/users/me/cache-invalidate', requireAuth, standardUserLimiter, invalidateUserCache);

// Chats & Messages
v1Router.get('/chats/config', requireAuth, standardUserLimiter, getChatConfig);
v1Router.post(
  '/messages/validate',
  requireAuth,
  standardUserLimiter,
  validateBody(messageValidateSchema),
  validateMessagePayload
);

// Groups
v1Router.get('/groups/policies', requireAuth, standardUserLimiter, getGroupPolicies);
v1Router.post(
  '/groups/validate',
  requireAuth,
  standardUserLimiter,
  validateBody(createGroupPolicySchema),
  (req, res) => {
    res.status(200).json({ valid: true, group: req.body });
  }
);

// Calls
v1Router.get('/calls/status', requireAuth, standardUserLimiter, getCallingStatus);
v1Router.post(
  '/calls/token',
  requireAuth,
  callTokenLimiter,
  validateBody(callTokenRequestSchema),
  createCallToken
);
v1Router.get('/calls/ice-servers', requireAuth, standardUserLimiter, listIceServers);

// Notifications
v1Router.get('/notifications/schema', requireAuth, standardUserLimiter, getNotificationPreferencesSchema);
