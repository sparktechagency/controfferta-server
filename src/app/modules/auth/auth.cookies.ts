import { NextFunction, Request, Response } from 'express';
import config from '../../../config';

export const AUTH_COOKIE = {
  access: 'accessToken',
  refresh: 'refreshToken',
} as const;

// Covers every API version. /api/v1 matches. /api/v2 will too.
const API_PATH = '/api';

const EXPIRE_UNITS_MS: Record<string, number> = {
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
};

// Browsers and WebViews send these. Page script cannot. Native apps omit them.
export const isBrowserRequest = (req: Request) =>
  Boolean(
    req.get('sec-fetch-mode') ||
      req.get('sec-fetch-site') ||
      req.get('sec-fetch-dest'),
  );

const parseUrl = (value?: string) => {
  if (!value) return null;
  try {
    return new URL(value);
  } catch {
    return null;
  }
};

const isLocalHostname = (hostname: string) =>
  hostname === 'localhost' ||
  hostname.endsWith('.localhost') ||
  hostname === '127.0.0.1';

// localhost and an IP are their own site. Other hosts use the last two labels.
const siteKey = (hostname: string) => {
  if (isLocalHostname(hostname) || /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) {
    return hostname;
  }

  const labels = hostname.split('.').filter(Boolean);
  if (labels.length <= 2) return hostname;
  return labels.slice(-2).join('.');
};

const hostnameOf = (value?: string) =>
  parseUrl(value)?.hostname.toLowerCase() ?? '';

const isLocalhostOrigin = (origin: string) =>
  isLocalHostname(hostnameOf(origin));

const requestIsHttps = (req?: Request) => {
  if (!req) return false;
  if (req.secure) return true;
  const proto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
  return proto === 'https';
};

// Configured web apps on another site than the API.
const isConfiguredCrossSite = () => {
  const backend = hostnameOf(config.backend_url);
  if (!backend) return false;

  const apiSite = siteKey(backend);
  return [config.frontend_url, config.dashboard_url].some(url => {
    const host = hostnameOf(url);
    return Boolean(host) && siteKey(host) !== apiSite;
  });
};

// "1d" style JWT expiry. Anything else lasts one day.
const maxAgeMs = (expiresIn: string | undefined, fallback: string) => {
  const match = /^(\d+)([smhd])$/.exec((expiresIn || fallback).trim());
  if (!match) return EXPIRE_UNITS_MS.d;
  return Number(match[1]) * EXPIRE_UNITS_MS[match[2]];
};

// Omit maxAge when clearing so the browser drops the cookie immediately.
const cookieOptions = (req?: Request, maxAge?: number) => {
  // Plain HTTP cannot use Secure or SameSite=None.
  if (!requestIsHttps(req)) {
    return {
      httpOnly: true,
      path: API_PATH,
      sameSite: 'lax' as const,
      secure: false,
      ...(maxAge === undefined ? {} : { maxAge }),
    };
  }

  // Localhost → remote HTTPS API needs None even when FE/BE share a site in config.
  const remoteApi = !isLocalHostname(hostnameOf(config.backend_url));
  const crossSite =
    isConfiguredCrossSite() ||
    (isLocalhostOrigin(req?.get('origin') || '') && remoteApi);
  const sameSite: 'lax' | 'none' = crossSite ? 'none' : 'lax';
  const secure = sameSite === 'none' || config.node_env === 'production';

  return {
    httpOnly: true,
    path: API_PATH,
    sameSite,
    secure,
    ...(maxAge === undefined ? {} : { maxAge }),
  };
};

export const setAuthCookies = (
  req: Request,
  res: Response,
  tokens: { accessToken: string; refreshToken: string },
) => {
  res.cookie(
    AUTH_COOKIE.access,
    tokens.accessToken,
    cookieOptions(req, maxAgeMs(config.jwt.jwt_expire_in, '1d')),
  );
  res.cookie(
    AUTH_COOKIE.refresh,
    tokens.refreshToken,
    cookieOptions(req, maxAgeMs(config.jwt.jwt_refresh_expire_in, '7d')),
  );
};

export const clearAuthCookies = (req: Request, res: Response) => {
  res.clearCookie(AUTH_COOKIE.access, cookieOptions(req));
  res.clearCookie(AUTH_COOKIE.refresh, cookieOptions(req));
};

// localhost → remote http API cannot rely on cookies; return Bearer tokens too.
export const browserNeedsTokenBody = (req: Request) => {
  if (requestIsHttps(req)) return false;
  if (!isLocalhostOrigin(req.get('origin') || '')) return false;

  const requestHost = String(req.get('host') || '')
    .split(':')[0]
    .toLowerCase();
  return Boolean(requestHost) && !isLocalHostname(requestHost);
};

// Website, dashboard, API, plus CORS_EXTRA_ORIGINS. Empty or invalid URLs are skipped.
const trustedOrigins = () =>
  [
    config.frontend_url,
    config.dashboard_url,
    config.backend_url,
    ...config.cors_extra_origins,
  ].flatMap(value => {
    const origin = parseUrl(value)?.origin;
    return origin ? [origin] : [];
  });

export const isTrustedOrigin = (origin: string) =>
  trustedOrigins().includes(origin) || isLocalhostOrigin(origin);

// Copy the refresh cookie into the body for Zod validation.
export const preferRefreshCookie = (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  const refreshToken = req.cookies?.[AUTH_COOKIE.refresh];
  if (
    isBrowserRequest(req) &&
    typeof refreshToken === 'string' &&
    refreshToken
  ) {
    req.body = { ...(req.body ?? {}), refreshToken };
  }

  next();
};
