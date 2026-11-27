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

router.get(
  '/admin/overview',
  auth(UserRole.Admin, UserRole.SuperAdmin),
  AnalyticsController.getAdminDashboardOverviewController,
);

router.get(
  '/admin/revenue-by-category',
  auth(UserRole.Admin, UserRole.SuperAdmin),
  AnalyticsController.getAdminRevenueByCategoryController,
);

export const analyticsRoutes = router;
