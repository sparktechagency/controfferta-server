export enum PlatformReviewStatus {
  Pending = 'pending',
  Published = 'published',
  Hidden = 'hidden',
}

export const PLATFORM_REVIEW_CACHE_TTL_SECONDS = 10 * 60;
export const PLATFORM_REVIEW_CACHE_VERSION_KEY = 'platform-review:version';
export const PLATFORM_REVIEW_LIST_PREFIX = 'platform-review:list';
export const PLATFORM_REVIEW_SUMMARY_PREFIX = 'platform-review:summary';
