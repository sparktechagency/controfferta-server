import { redis } from '../../../config/redis';
import {
  PLATFORM_REVIEW_CACHE_TTL_SECONDS,
  PLATFORM_REVIEW_CACHE_VERSION_KEY,
  PLATFORM_REVIEW_LIST_PREFIX,
  PLATFORM_REVIEW_SUMMARY_PREFIX,
} from './platformReview.constant';

// A write bumps the version so the next read misses the previous list and summary.
const clearPublishedReviewCache = () =>
  redis.incr(PLATFORM_REVIEW_CACHE_VERSION_KEY);

const cacheVersion = async () =>
  (await redis.get(PLATFORM_REVIEW_CACHE_VERSION_KEY)) ?? '0';

const isFirstPage = (query: Record<string, unknown>) =>
  (Number(query.page) || 1) === 1;

const listCacheKey = (version: string, query: Record<string, unknown>) => {
  const stableQuery = Object.keys(query)
    .filter(key => key !== 'page')
    .sort()
    .map(key => `${key}=${query[key] ?? ''}`)
    .join('&');

  return `${PLATFORM_REVIEW_LIST_PREFIX}:${version}:${stableQuery}`;
};

const summaryCacheKey = (version: string) =>
  `${PLATFORM_REVIEW_SUMMARY_PREFIX}:${version}`;

const readCache = async <T>(key: string): Promise<T | null> => {
  const raw = await redis.get(key);
  if (!raw) return null;
  return JSON.parse(raw) as T;
};

const writeCache = (key: string, value: unknown) =>
  redis.set(
    key,
    JSON.stringify(value),
    'EX',
    PLATFORM_REVIEW_CACHE_TTL_SECONDS,
  );

export const PlatformReviewHelper = {
  clearPublishedReviewCache,
  cacheVersion,
  isFirstPage,
  listCacheKey,
  summaryCacheKey,
  readCache,
  writeCache,
};
