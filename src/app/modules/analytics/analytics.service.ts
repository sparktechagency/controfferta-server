import { StatusCodes } from 'http-status-codes';
import { JwtPayload } from 'jsonwebtoken';
import ApiError from '../../../errors/ApiError';
import { redis } from '../../../config/redis';
import { CreditLedgerType } from '../creditLedger/creditLedger.constant';
import { CreditLedger } from '../creditLedger/creditLedger.model';
import { CreditPaymentStatus } from '../creditPurchase/creditPurchase.constant';
import { CreditPurchase } from '../creditPurchase/creditPurchase.model';
import { LeadStatus } from '../lead/lead.constant';
import { Lead } from '../lead/lead.model';
import { LeadAccess } from '../leadAccess/leadAccess.model';
import { Provider } from '../provider/provider.model';
import { User } from '../user/user.model';
import {
  IAdminDashboardOverview,
  IProviderDashboardOverview,
} from './analytics.interface';

const getProviderDashboardOverviewService = async (
  user: JwtPayload,
): Promise<IProviderDashboardOverview> => {
  const provider = await Provider.findOne({ user: user.id });
  if (!provider) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Provider profile not found');
  }

  const [availableLeads, unlockedLeads, creditsUsedAgg] = await Promise.all([
    Lead.countDocuments({ isDeleted: false, status: LeadStatus.Accepted }),
    LeadAccess.countDocuments({ provider: provider._id, isDeleted: false }),
    CreditLedger.aggregate<{ total: number }>([
      {
        $match: {
          provider: provider._id,
          type: CreditLedgerType.Unlock,
        },
      },
      {
        $group: {
          _id: null,
          total: { $sum: { $abs: '$amount' } },
        },
      },
    ]),
  ]);

  const creditsUsed = creditsUsedAgg[0]?.total ?? 0;

  return {
    availableCredits: provider.creditBalance ?? 0,
    unlockedLeads,
    availableLeads,
    creditsUsed,
  };
};

const ADMIN_OVERVIEW_CACHE_KEY = 'analytics:admin:overview';
const ADMIN_OVERVIEW_CACHE_TTL = 120; // 2 minutes

const getAdminDashboardOverviewService =
  async (): Promise<IAdminDashboardOverview> => {
    try {
      const cached = await redis.get(ADMIN_OVERVIEW_CACHE_KEY);
      if (cached) {
        return JSON.parse(cached) as IAdminDashboardOverview;
      }
    } catch (error) {
      console.error('Redis get error:', error);
    }

    const [
      totalUsers,
      totalCompanies,
      totalLeads,
      soldLeads,
      creditPurchasesAgg,
    ] = await Promise.all([
      User.countDocuments({ isDeleted: false }),
      Provider.countDocuments(),
      Lead.countDocuments({ isDeleted: false }),
      LeadAccess.countDocuments({ isDeleted: false }),
      CreditPurchase.aggregate<{ totalAmount: number }>([
        {
          $match: {
            isDeleted: false,
            paymentStatus: CreditPaymentStatus.Paid,
          },
        },
        {
          $group: {
            _id: null,
            totalAmount: { $sum: '$pricing.total' },
          },
        },
      ]),
    ]);

    const creditsPurchased = creditPurchasesAgg[0]?.totalAmount ?? 0;

    const result: IAdminDashboardOverview = {
      totalUsers,
      totalBuyers: totalCompanies,
      totalCompanies,
      totalLeads,
      soldLeads,
      creditsPurchased,
    };

    try {
      await redis.set(
        ADMIN_OVERVIEW_CACHE_KEY,
        JSON.stringify(result),
        'EX',
        ADMIN_OVERVIEW_CACHE_TTL,
      );
    } catch (error) {
      console.error('Redis set error:', error);
    }

    return result;
  };

export const AnalyticsServices = {
  getProviderDashboardOverviewService,
  getAdminDashboardOverviewService,
};
