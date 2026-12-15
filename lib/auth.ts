import { z } from 'zod';
export const credentials = z.object({
  action: z.enum(['register', 'login']),
  email: z.string().trim().toLowerCase().max(254).email('Enter a valid work email address.'),
  password: z.string().min(1, 'Enter your password.').max(128, 'Password must be no more than 128 characters.'),
  company: z.string().trim().min(1, 'Enter your company name.').max(80, 'Company name must be no more than 80 characters.').optional(),
  invite: z.string().regex(/^[a-zA-Z0-9_-]{43}$/).optional(),
}).superRefine((data, ctx) => {
  if (data.action === 'register' && data.password.length < 12) ctx.addIssue({ code: 'custom', path: ['password'], message: 'Choose a password with at least 12 characters.' });
});
export function authFailure(error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'UNKNOWN';
  if (code === 'P2002') return { status: 409, code: 'EMAIL_EXISTS', error: 'An account with this email already exists. Sign in to your workspace instead.' };
  return { status: 503, code: 'AUTH_UNAVAILABLE', error: 'Account service is temporarily unavailable. Please try again shortly.' };
}
