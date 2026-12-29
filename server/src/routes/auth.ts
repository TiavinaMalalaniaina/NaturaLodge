import { Router, Request, Response } from 'express';
import { authenticate, AuthRequest } from '../middleware/auth';
import { asyncHandler } from '../middleware/asyncHandler';
import { loginSchema } from '../validation/auth.schema';
import { AppError } from '../errors/AppError';
import * as authService from '../services/auth.service';
import { resetPasswordSchema } from '../validation/resetPassword.schema';
import { accountUpdateSchema, changePasswordSchema } from '../validation/staff.schema';

export const authRouter = Router();

authRouter.post('/login', asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.json(await authService.login(parsed.data, req.ip ?? ''));
}));

authRouter.get('/me', authenticate, asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  res.json(await authService.getMe(req.user!.id));
}));

authRouter.patch('/me', authenticate, asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = accountUpdateSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.json(await authService.updateMe(req.user!.id, parsed.data));
}));

authRouter.post('/me/password', authenticate, asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.json(await authService.changePassword(req.user!.id, parsed.data));
}));

authRouter.patch('/reset-password', asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const parsed = resetPasswordSchema.safeParse(req.body?.body ?? req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  const { token, password } = parsed.data;

  try {
    await authService.resetPassword(token, password);
    res.json({ message: 'Password reset successful' });
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    res.status(400).json({ error: error.message });
  }
}));

authRouter.get('/verify-reset-token', asyncHandler(async (req: Request, res: Response): Promise<void> => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  const token = req.query.token as string;
  if (!token) {
    res.status(400).json({ message: 'Token is required' });
    return;
  }

  try {
    const { user } = await authService.verifyResetToken(token);
    res.json({ message: 'Token is valid', user });
  } catch (error: any) {
    res.status(400).json({ message: error.message || 'Invalid or expired token' });
  }
}));
