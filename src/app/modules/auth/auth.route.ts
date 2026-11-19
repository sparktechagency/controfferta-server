import express, { Request } from 'express';
import auth from '../../middlewares/auth';
import { rateLimiter } from '../../middlewares/rateLimit';
import validateRequest from '../../middlewares/validateRequest';
import {
  OTP_RESEND_GAP_MESSAGE,
  OTP_RESEND_GAP_MS,
  OTP_SEND_LIMIT,
  OTP_SEND_RATE_LIMIT_MESSAGE,
  OTP_SEND_WINDOW_MS,
  OTP_VERIFY_LIMIT,
  OTP_VERIFY_RATE_LIMIT_MESSAGE,
  OTP_VERIFY_WINDOW_MS,
} from './auth.constant';
import { preferRefreshCookie } from './auth.cookies';
import { AuthController } from './auth.controller';
import { AuthValidation } from './auth.validation';
const router = express.Router();

// ----------------- Rate Limiters -----------------
// Key generator for OTP rate limiting: email address
const otpEmailKey = (req: Request) => {
  const email = String(req.body?.email ?? '')
    .trim()
    .toLowerCase();
  return email ? `email:${email}` : 'email:missing';
};

// Burst cap on login: at most 15 logins in 15 minutes (per client)
const loginLimiter = rateLimiter({
  prefix: 'auth_login',
  windowMs: 15 * 60 * 1000,
  max: 15,
});

// Minimum wait between two OTP sends for the same email, so resend is not spammed
const otpResendGapLimiter = rateLimiter({
  prefix: 'auth_otp_resend_gap',
  windowMs: OTP_RESEND_GAP_MS,
  max: 1,
  message: OTP_RESEND_GAP_MESSAGE,
  keyGenerator: otpEmailKey,
});

// Burst cap on forget-password / generate-otp: at most 5 sends in 15 minutes (per client)
const otpLimiter = rateLimiter({
  prefix: 'auth_otp',
  windowMs: OTP_SEND_WINDOW_MS,
  max: OTP_SEND_LIMIT,
  message: OTP_SEND_RATE_LIMIT_MESSAGE,
});

// Total OTP verify attempts in 15 minutes window is:
// every send × its wrong attempts, plus one spare batch for expired-code retries
const verifyEmailLimiter = rateLimiter({
  prefix: 'auth_verify_email',
  windowMs: OTP_VERIFY_WINDOW_MS,
  max: OTP_VERIFY_LIMIT,
  message: OTP_VERIFY_RATE_LIMIT_MESSAGE,
});

// Burst cap on reset-password: at most 10 resets in 15 minutes (per client)
const resetPasswordLimiter = rateLimiter({
  prefix: 'auth_reset_password',
  windowMs: 15 * 60 * 1000,
  max: 10,
});

// ----------------- Auth Routes -----------------
router.post(
  '/login',
  loginLimiter,
  validateRequest(AuthValidation.createLoginZodSchema),
  AuthController.loginUser,
);

router.post(
  '/forget-password',
  otpResendGapLimiter,
  otpLimiter,
  validateRequest(AuthValidation.createForgetPasswordZodSchema),
  AuthController.forgetPassword,
);

router.post(
  '/generate-otp',
  otpResendGapLimiter,
  otpLimiter,
  validateRequest(AuthValidation.createForgetPasswordZodSchema),
  AuthController.forgetPassword,
);

router.post(
  '/verify-email',
  verifyEmailLimiter,
  validateRequest(AuthValidation.createVerifyEmailZodSchema),
  AuthController.verifyEmail,
);

router.post(
  '/reset-password',
  resetPasswordLimiter,
  validateRequest(AuthValidation.createResetPasswordZodSchema),
  AuthController.resetPassword,
);

router.post(
  '/change-password',
  auth(),
  validateRequest(AuthValidation.createChangePasswordZodSchema),
  AuthController.changePassword,
);

router.post(
  '/refresh-token',
  preferRefreshCookie,
  validateRequest(AuthValidation.refreshTokenZodSchema),
  AuthController.refreshToken,
);

router.post(
  '/logout',
  auth(),
  validateRequest(AuthValidation.logoutZodSchema),
  AuthController.logout,
);

router.post('/logout-all', auth(), AuthController.logoutAll);

router.get('/sessions', auth(), AuthController.listSessions);

export const AuthRoutes = router;
