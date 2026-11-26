import { FilterQuery } from 'mongoose';
import { redis } from '../../../config/redis';
import { ICategory } from './category.interface';

export const CATEGORY_CACHE_KEY = 'categories:default';
export const CATEGORY_CACHE_TTL = 3600; // 1 hour

export interface ICategoryListResponse {
  data: ICategory[];
  pagination: {
    total: number;
    limit: number;
    page: number;
    totalPage: number;
  };
}

export const clearCategoryCache = async (): Promise<void> => {
  try {
    await redis.del(CATEGORY_CACHE_KEY);
  } catch (error) {
    console.error('Redis del error:', error);
  }
};

export const getCachedCategories =
  async (): Promise<ICategoryListResponse | null> => {
    try {
      const cached = await redis.get(CATEGORY_CACHE_KEY);
      return cached ? (JSON.parse(cached) as ICategoryListResponse) : null;
    } catch (error) {
      console.error('Redis get error:', error);
      return null;
    }
  };

export const setCachedCategories = async (
  data: ICategoryListResponse,
): Promise<void> => {
  try {
    await redis.set(
      CATEGORY_CACHE_KEY,
      JSON.stringify(data),
      'EX',
      CATEGORY_CACHE_TTL,
    );
  } catch (error) {
    console.error('Redis set error:', error);
  }
};

export const isCacheable = (query: Record<string, unknown>): boolean => {
  const { page, ...rest } = query;
  const hasFilterParams = Object.values(rest).some(
    val => val !== undefined && val !== '',
  );
  if (hasFilterParams) return false;
  return !page || page === '1' || page === 1;
};

// escape regex characters so a name is matched literally
export const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// match an active category by name, ignoring case
export const activeNameFilter = (
  name: string,
  excludeId?: string,
): FilterQuery<ICategory> => {
  const filter: FilterQuery<ICategory> = {
    isDeleted: false,
    name: { $regex: `^${escapeRegex(name.trim())}$`, $options: 'i' },
  };

  if (excludeId) filter._id = { $ne: excludeId };
  return filter;
};
