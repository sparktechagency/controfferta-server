// Redis keys for one login session and for the set of session ids owned by a user.
export const AUTH_SESSION_KEY_PREFIX = 'auth:session';
export const AUTH_USER_SESSIONS_KEY_PREFIX = 'auth:sessions';

// Per issued OTP: how many wrong verifies are allowed, and how long the code lives.
export const OTP_ATTEMPT_LIMIT = 5;
export const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const OTP_ATTEMPT_TTL_SECONDS = OTP_TTL_MS / 1000;

// Burst cap on forget-password / generate-otp: at most 5 sends in 15 minutes (per client).
export const OTP_SEND_WINDOW_MS = 15 * 60 * 1000;
export const OTP_SEND_LIMIT = 5;

// Minimum wait between two OTP sends for the same email, so resend is not spammed.
export const OTP_RESEND_GAP_MS = 60 * 1000;

// Verify must cover every send × its wrong attempts, plus one spare batch for expired-code retries
export const OTP_VERIFY_WINDOW_MS = OTP_SEND_WINDOW_MS;
export const OTP_VERIFY_LIMIT =
  OTP_SEND_LIMIT * OTP_ATTEMPT_LIMIT + OTP_ATTEMPT_LIMIT;

// Client-facing messages for the OTP lock and the three rate-limit buckets.
export const LOCKED_OTP_MESSAGE =
  'Too many incorrect codes. Request a new one.';
export const OTP_SEND_RATE_LIMIT_MESSAGE =
  'Too many code requests. Please wait before requesting another.';
export const OTP_RESEND_GAP_MESSAGE =
  'Please wait before requesting another code.';
export const OTP_VERIFY_RATE_LIMIT_MESSAGE =
  'Too many verification attempts. Please wait and try again later.';
