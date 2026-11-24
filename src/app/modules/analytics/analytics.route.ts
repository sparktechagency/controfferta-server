import express from 'express';
import auth from '../../middlewares/auth';
import { UserRole } from '../user/user.constant';
import { AnalyticsController } from './analytics.controller';

const router = express.Router();

router.get(
  '/provider/overview',
  auth(UserRole.Provider),
  AnalyticsController.getProviderDashboardOverviewController,
);

export const analyticsRoutes = router;
