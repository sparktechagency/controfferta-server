import { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import catchAsync from '../../../shared/catchAsync';
import sendResponse from '../../../shared/sendResponse';
import { AnalyticsServices } from './analytics.service';

const getProviderDashboardOverviewController = catchAsync(
  async (req: Request, res: Response) => {
    const result = await AnalyticsServices.getProviderDashboardOverviewService(
      req.user,
    );

    sendResponse(res, {
      statusCode: StatusCodes.OK,
      success: true,
      message: 'Provider dashboard overview retrieved successfully',
      data: result,
    });
  },
);

const getAdminDashboardOverviewController = catchAsync(
  async (req: Request, res: Response) => {
    const result = await AnalyticsServices.getAdminDashboardOverviewService();

    sendResponse(res, {
      statusCode: StatusCodes.OK,
      success: true,
      message: 'Admin dashboard overview retrieved successfully',
      data: result,
    });
  },
);

const getAdminRevenueByCategoryController = catchAsync(
  async (req: Request, res: Response) => {
    const result =
      await AnalyticsServices.getAdminRevenueByCategoryService();

    sendResponse(res, {
      statusCode: StatusCodes.OK,
      success: true,
      message: 'Admin revenue by category retrieved successfully',
      data: result,
    });
  },
);

export const AnalyticsController = {
  getProviderDashboardOverviewController,
  getAdminDashboardOverviewController,
  getAdminRevenueByCategoryController,
};
