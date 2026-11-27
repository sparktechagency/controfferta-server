import { StatusCodes } from 'http-status-codes';
import { JwtPayload } from 'jsonwebtoken';
import { Types } from 'mongoose';
import ApiError from '../../../errors/ApiError';
import { redis } from '../../../config/redis';
import { Category } from '../category/category.model';
import { CreditLedgerType } from '../creditLedger/creditLedger.constant';
import { CreditLedger } from '../creditLedger/creditLedger.model';
import { CreditPaymentStatus } from '../creditPurchase/creditPurchase.constant';
import { CreditPurchase } from '../creditPurchase/creditPurchase.model';
import { LeadStatus } from '../lead/lead.constant';
import { Lead } from '../lead/lead.model';
import { LeadAccessStatus } from '../leadAccess/leadAccess.constant';
import { LeadAccess } from '../leadAccess/leadAccess.model';
import { Provider } from '../provider/provider.model';
import { UserRole } from '../user/user.constant';
import { User } from '../user/user.model';
import {
  IAdminDashboardOverview,
  ICategoryRevenue,
  IProviderDashboardOverview,
} from './analytics.interface';
import {
  ADMIN_OVERVIEW_CACHE_KEY,
  ADMIN_OVERVIEW_CACHE_TTL,
  ADMIN_REVENUE_BY_CATEGORY_CACHE_KEY,
  ADMIN_REVENUE_BY_CATEGORY_CACHE_TTL,
} from './analytics.constant';

// ---------------- Provider dashboard overview---------------- 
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

// ---------------- Admin dashboard overview---------------- 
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
      User.countDocuments({
        isDeleted: false,
        role: { $nin: [UserRole.Admin, UserRole.SuperAdmin] },
      }),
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

// ---------------- Admin revenue by category---------------- 
const getAdminRevenueByCategoryService = async (): Promise<
  ICategoryRevenue[]
> => {
  try {
    const cached = await redis.get(ADMIN_REVENUE_BY_CATEGORY_CACHE_KEY);
    if (cached) {
      return JSON.parse(cached) as ICategoryRevenue[];
    }
  } catch (error) {
    console.error('Redis get error:', error);
  }

  const [paidPurchases, leadAccessAgg, categories, providers] =
    await Promise.all([
      CreditPurchase.find({
        isDeleted: false,
        paymentStatus: CreditPaymentStatus.Paid,
      })
        .select('provider pricing')
        .lean(),
      LeadAccess.aggregate<{
        _id: Types.ObjectId | null;
        unlockedLeadsCount: number;
        creditsSpent: number;
      }>([
        {
          $match: {
            isDeleted: false,
            status: LeadAccessStatus.Unlocked,
          },
        },
        {
          $lookup: {
            from: 'leads',
            localField: 'lead',
            foreignField: '_id',
            as: 'leadDoc',
          },
        },
        { $unwind: '$leadDoc' },
        {
          $match: {
            'leadDoc.isDeleted': false,
          },
        },
        {
          $group: {
            _id: '$leadDoc.category',
            unlockedLeadsCount: { $sum: 1 },
            creditsSpent: { $sum: '$creditCost' },
          },
        },
      ]),
      Category.find({ isDeleted: false }).lean(),
      Provider.find({}).select('_id interestedCategories').lean(),
    ]);

  const totalPaidRevenue = paidPurchases.reduce(
    (sum, p) => sum + (p.pricing?.total ?? 0),
    0,
  );

  const providerCategoriesMap = new Map<string, string[]>();
  for (const prov of providers) {
    const catIds = (prov.interestedCategories ?? [])
      .map(c => c.toString())
      .filter(Boolean);
    providerCategoriesMap.set(prov._id.toString(), catIds);
  }

  const activeCategoryIds = new Set(categories.map(c => c._id.toString()));
  const categoryStatsMap = new Map<
    string,
    { unlockedLeadsCount: number; creditsSpent: number; revenue: number }
  >();

  for (const cat of categories) {
    categoryStatsMap.set(cat._id.toString(), {
      unlockedLeadsCount: 0,
      creditsSpent: 0,
      revenue: 0,
    });
  }

  let totalCreditsSpent = 0;
  for (const stat of leadAccessAgg) {
    const catId = stat._id ? stat._id.toString() : '';
    totalCreditsSpent += stat.creditsSpent;
    if (catId && activeCategoryIds.has(catId)) {
      const entry = categoryStatsMap.get(catId)!;
      entry.unlockedLeadsCount = stat.unlockedLeadsCount;
      entry.creditsSpent = stat.creditsSpent;
    }
  }

  if (totalCreditsSpent > 0 && totalPaidRevenue > 0) {
    for (const stats of categoryStatsMap.values()) {
      if (stats.creditsSpent > 0) {
        stats.revenue = Number(
          (
            (stats.creditsSpent / totalCreditsSpent) *
            totalPaidRevenue
          ).toFixed(2),
        );
      }
    }
  } else if (totalPaidRevenue > 0) {
    for (const purchase of paidPurchases) {
      const provId = purchase.provider?.toString() ?? '';
      const provCats = (providerCategoriesMap.get(provId) ?? []).filter(id =>
        activeCategoryIds.has(id),
      );
      const purchaseAmount = purchase.pricing?.total ?? 0;

      if (provCats.length > 0) {
        const splitAmount = purchaseAmount / provCats.length;
        for (const catId of provCats) {
          const entry = categoryStatsMap.get(catId);
          if (entry) {
            entry.revenue += splitAmount;
          }
        }
      } else if (categories.length > 0) {
        const splitAmount = purchaseAmount / categories.length;
        for (const cat of categories) {
          const entry = categoryStatsMap.get(cat._id.toString());
          if (entry) {
            entry.revenue += splitAmount;
          }
        }
      }
    }
  }

  const result: ICategoryRevenue[] = categories.map(cat => {
    const catId = cat._id.toString();
    const stats = categoryStatsMap.get(catId)!;
    const revenue = Number(stats.revenue.toFixed(2));
    const percentage =
      totalPaidRevenue > 0
        ? Number(((revenue / totalPaidRevenue) * 100).toFixed(1))
        : 0;

    return {
      categoryId: catId,
      categoryName: cat.name,
      revenue,
      currency: 'EUR',
      percentage,
      unlockedLeadsCount: stats.unlockedLeadsCount,
      creditsSpent: stats.creditsSpent,
    };
  });

  result.sort((a, b) => {
    if (b.revenue !== a.revenue) {
      return b.revenue - a.revenue;
    }
    if (b.creditsSpent !== a.creditsSpent) {
      return b.creditsSpent - a.creditsSpent;
    }
    return a.categoryName.localeCompare(b.categoryName);
  });

  try {
    await redis.set(
      ADMIN_REVENUE_BY_CATEGORY_CACHE_KEY,
      JSON.stringify(result),
      'EX',
      ADMIN_REVENUE_BY_CATEGORY_CACHE_TTL,
    );
  } catch (error) {
    console.error('Redis set error:', error);
  }

  return result;
};

export const AnalyticsServices = {
  getProviderDashboardOverviewService,
  getAdminDashboardOverviewService,
  getAdminRevenueByCategoryService,
};
