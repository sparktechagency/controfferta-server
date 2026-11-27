import { redis } from '../../../config/redis';

export const ADMIN_OVERVIEW_CACHE_KEY = 'analytics:admin:overview';
export const ADMIN_OVERVIEW_CACHE_TTL = 120; // 2 minutes

export const ADMIN_REVENUE_BY_CATEGORY_CACHE_KEY =
  'analytics:admin:revenue-by-category';
export const ADMIN_REVENUE_BY_CATEGORY_CACHE_TTL = 120; // 2 minutes

export const clearAnalyticsCache = async (): Promise<void> => {
  try {
    await redis.del(
      ADMIN_OVERVIEW_CACHE_KEY,
      ADMIN_REVENUE_BY_CATEGORY_CACHE_KEY,
    );
  } catch (error) {
    console.error('Redis del error in analytics:', error);
  }
};
