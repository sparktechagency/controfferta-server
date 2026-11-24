import { StatusCodes } from 'http-status-codes';
import { JwtPayload } from 'jsonwebtoken';
import ApiError from '../../../errors/ApiError';
import { CreditLedgerType } from '../creditLedger/creditLedger.constant';
import { CreditLedger } from '../creditLedger/creditLedger.model';
import { LeadStatus } from '../lead/lead.constant';
import { Lead } from '../lead/lead.model';
import { LeadAccess } from '../leadAccess/leadAccess.model';
import { Provider } from '../provider/provider.model';
import { IProviderDashboardOverview } from './analytics.interface';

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

export const AnalyticsServices = {
  getProviderDashboardOverviewService,
};
