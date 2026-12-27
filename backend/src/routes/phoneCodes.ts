/**
 * A code on the phone at sign-in (iTiger): each person's own phone, the
 * second-factor step, and recovering a forgotten password.
 */
import { Router, type NextFunction, type Request, type Response } from 'express';
import bcrypt from 'bcryptjs';
import { query, queryOne } from '../config/database';
import { requireAuth, verifyRawToken } from '../middleware/auth';
import { rateLimitRedis } from '../middleware/rateLimitRedis';
import { parsePhone, SmsInputError } from '../services/sms/config';
import { SmsError } from '../services/sms/infobipClient';
import { EvolutionError } from '../services/whatsapp/evolutionClient';
import {
  availableChannels, checkCode, CodeError, forgetCodes, isChannel, isUse, newBackupCodes, OFFLINE, sendCode, sendCodeOnline,
  takeBackupCode, type CodeChannel, type CodeUse,
} from '../services/phoneCodes';
import { codeStatus } from '../services/codeStatus';
import { challengeSolved, checkQuestion } from '../utils/loginChallenge';
import { recordRightPassword } from '../utils/loginGuard';
import { passwordLoginEnabled } from '../utils/passwordLogin';
import { validatePassword } from '../utils/passwordPolicy';
import { pendingLoginBinding } from '../utils/pendingLogin';
import { sessionResponse } from '../utils/sessionResponse';
import { forgetSessionAccount } from '../utils/sessionState';
import { recordTotpFailure, totpLockedOut } from '../utils/totpGuard';

const router = Router();

const passwordOnly = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
  if (await passwordLoginEnabled()) return next();
  res.status(403).json({ error: 'Password sign-in is turned off on this server. Sign in with SSO.' });
};

/** The message of a failure the person can act on; null for any other. */
const sendProblem = (err: unknown): string | null =>
  (err instanceof SmsInputError || err instanceof SmsError || err instanceof EvolutionError || err instanceof CodeError ? err.message : null);

const handle = (fn: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
  try {
    await fn(req, res);
  } catch (err) {
    const message = sendProblem(err);
    if (message === null) throw err;
    res.status(err instanceof CodeError && err.kind === 'limit' ? 429 : 400).json({ error: message });
  }
};

const WRONG_CODE = 'Código errado ou vencido.';

/** GET /code-status — public, for the sign-in page. `online`: the server can send a code now. */
router.get('/code-status', rateLimitRedis({ windowSec: 60, max: 30, keyPrefix: 'code-status', allMethods: true }), async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const [channels, online] = await Promise.all([availableChannels(), codeStatus()]);
  res.json({ configured: channels.sms || channels.whatsapp, online: online.sms || online.whatsapp });
});

// ─── My phone ────────────────────────────────────────────────────────────────

interface Account {
  id: number; password_hash: string | null; totp_enabled: boolean; code_phone: string | null; code_channel: CodeChannel | null; code_use: CodeUse | null;
}
const account = (id: number) => queryOne<Account>(
  `SELECT id, password_hash, totp_enabled, code_phone, code_channel, code_use FROM users WHERE id = $1`, [id]);

// As in routes/auth.ts: these check the password inside a session.
const recheck = rateLimitRedis({ windowSec: 15 * 60, max: 10, keyPrefix: 'credential-recheck' });

/** The signed-in account once its password checks out; answers and returns null otherwise. 400, not 401, which would sign out. */
async function withPassword(req: Request, res: Response): Promise<Account | null> {
  const user = await account(req.user!.userId);
  if (!user?.password_hash) {
    res.status(400).json({ error: 'Esta conta entra pelo SSO e não tem senha no painel.' });
    return null;
  }
  if (typeof req.body?.password !== 'string' || !(await bcrypt.compare(req.body.password, user.password_hash))) {
    res.status(400).json({ error: 'Incorrect password', code: 'credential_rejected' });
    return null;
  }
  return user;
}

const APP_IN_USE = 'O aplicativo autenticador já é o seu segundo fator. Use o celular para recuperar a senha.';

router.get('/phone', requireAuth, async (req, res) => {
  const user = await account(req.user!.userId);
  res.json({ phone: user?.code_phone ?? null, channel: user?.code_channel ?? null, use: user?.code_use ?? null, channels: await availableChannels() });
});

/** Send a code to a phone, to prove it is this person's. Nothing is saved until /phone/confirm. */
router.post('/phone/start', requireAuth, passwordOnly, recheck, handle(async (req, res) => {
  const phone = parsePhone(req.body?.phone);
  const channel: unknown = req.body?.channel;
  if (!isChannel(channel) || !(await availableChannels())[channel]) return res.status(400).json({ error: 'Escolha SMS ou WhatsApp.' });
  const user = await withPassword(req, res);
  if (!user) return undefined;
  // By the channel chosen, with no other in its place: this also proves that it works.
  if (!(await codeStatus())[channel]) return res.status(503).json({ error: OFFLINE });
  await sendCode(user.id, 'verify', channel, phone);
  return res.json({ ok: true });
}));

router.post('/phone/confirm', requireAuth, passwordOnly, recheck, handle(async (req, res) => {
  const use: unknown = req.body?.use;
  if (!isUse(use)) return res.status(400).json({ error: 'Escolha para que o celular vai servir.' });
  if (use === '2fa' && (await account(req.user!.userId))?.totp_enabled) return res.status(400).json({ error: APP_IN_USE });
  const proved = await checkCode(req.user!.userId, 'verify', req.body?.code);
  if (!proved) return res.status(400).json({ error: WRONG_CODE, code: 'credential_rejected' });
  await query(`UPDATE users SET code_phone = $1, code_channel = $2, code_use = $3 WHERE id = $4`, [proved.phone, proved.channel, use, req.user!.userId]);
  await forgetCodes(req.user!.userId);
  return res.json({ ok: true, backup_codes: use === '2fa' ? await newBackupCodes(req.user!.userId) : null });
}));

/** Also makes new backup codes, when the phone already was the second factor. */
router.post('/phone/use', requireAuth, passwordOnly, recheck, handle(async (req, res) => {
  const use: unknown = req.body?.use;
  if (!isUse(use)) return res.status(400).json({ error: 'Escolha para que o celular vai servir.' });
  const user = await withPassword(req, res);
  if (!user) return undefined;
  if (!user.code_phone) return res.status(400).json({ error: 'Confirme um celular primeiro.' });
  if (use === '2fa' && user.totp_enabled) return res.status(400).json({ error: APP_IN_USE });
  await query(`UPDATE users SET code_use = $1 WHERE id = $2`, [use, user.id]);
  await forgetCodes(user.id);
  return res.json({ ok: true, backup_codes: use === '2fa' ? await newBackupCodes(user.id) : null });
}));

router.post('/phone/remove', requireAuth, passwordOnly, recheck, handle(async (req, res) => {
  const user = await withPassword(req, res);
  if (!user) return undefined;
  await query(`UPDATE users SET code_phone = NULL, code_channel = NULL, code_use = NULL, backup_codes = NULL WHERE id = $1`, [user.id]);
  await forgetCodes(user.id);
  return res.json({ ok: true });
}));

// ─── Second factor ───────────────────────────────────────────────────────────

interface PendingUser {
  id: number; username: string; role: string; must_change_password: boolean; session_version: number;
  totp_enabled: boolean; code_phone: string | null; code_use: CodeUse | null;
}

/** The account behind a password that was accepted; answers 401 and returns null when that no longer stands. */
async function pendingUser(req: Request, res: Response): Promise<PendingUser | null> {
  const over = () => { res.status(401).json({ error: 'Your sign-in expired. Sign in again.', code: 'login_expired' }); return null; };
  let payload: { userId: number; step?: unknown; sv?: unknown; tf?: unknown };
  try {
    payload = verifyRawToken(String(req.body?.code_token ?? ''));
  } catch {
    return over();
  }
  if (payload.step !== 'phone') return over();
  const binding = await pendingLoginBinding(payload.userId);
  if (payload.sv !== binding.sv || payload.tf !== binding.tf) return over();
  const user = await queryOne<PendingUser>(
    `SELECT id, username, role, must_change_password, session_version, totp_enabled, code_phone, code_use FROM users WHERE id = $1`, [payload.userId]);
  if (!user?.code_phone || user.code_use !== '2fa' || user.totp_enabled) return over();
  return user;
}

/** Another code, by the same channel or the other. */
router.post('/code/send', passwordOnly, rateLimitRedis({ windowSec: 60, max: 5, keyPrefix: 'code-send' }), handle(async (req, res) => {
  const channel: unknown = req.body?.channel;
  if (!isChannel(channel) || !(await availableChannels())[channel]) return res.status(400).json({ error: 'Escolha SMS ou WhatsApp.' });
  const user = await pendingUser(req, res);
  if (!user) return undefined;
  if (!(await codeStatus())[channel]) return res.status(503).json({ error: OFFLINE });
  await sendCode(user.id, 'login', channel, user.code_phone!);
  return res.json({ ok: true });
}));

router.post('/code/verify', passwordOnly, rateLimitRedis({ windowSec: 60, max: 5, keyPrefix: 'code-verify' }), handle(async (req, res) => {
  const user = await pendingUser(req, res);
  if (!user) return undefined;
  res.locals.auditUsername = user.username;
  if (await totpLockedOut(user.id)) {
    return res.status(429).json({ error: 'Too many wrong codes. Wait 15 minutes, then sign in again.' });
  }
  const right = await checkCode(user.id, 'login', req.body?.code);
  if (right?.phone !== user.code_phone && !(await takeBackupCode(user.id, req.body?.code))) {
    await recordTotpFailure(user.id);
    return res.status(401).json({ error: WRONG_CODE });
  }
  await query(`UPDATE users SET totp_failures = 0, totp_failures_until = NULL WHERE id = $1`, [user.id]);
  return res.json(await sessionResponse(user));
}));

// ─── Forgotten password ──────────────────────────────────────────────────────

const RECOVERABLE = `SELECT id, username, code_phone, code_channel FROM users
  WHERE username = $1 AND code_use = 'recovery' AND code_phone IS NOT NULL AND password_hash IS NOT NULL`;
type Recoverable = { id: number; username: string; code_phone: string; code_channel: CodeChannel };
const isUsername = (v: unknown): v is string => typeof v === 'string' && v !== '' && v.length <= 200;

/** The same answer, as quickly, whether or not the account exists or can be recovered. */
router.post('/recover/start', passwordOnly, rateLimitRedis({ windowSec: 15 * 60, max: 10, keyPrefix: 'recover-start' }), async (req, res) => {
  const { username, challenge, question } = (req.body ?? {}) as Record<string, unknown>;
  if (!isUsername(username)) return res.status(400).json({ error: 'Informe o usuário.' });
  if (!(await challengeSolved(username, challenge))) {
    return res.status(400).json({ error: 'This sign-in could not be verified. Reload the page and try again.', code: 'challenge_failed' });
  }
  const sum = await checkQuestion(question);
  if (sum === 'invalid') return res.status(400).json({ error: 'The sum expired. Answer the new one.', code: 'question_expired' });
  if (sum === 'wrong') return res.status(400).json({ error: 'Wrong answer to the sum. Answer the new one.', code: 'question_wrong' });

  // The same for every account, so it tells nothing about this one.
  const online = await codeStatus();
  if (!online.sms && !online.whatsapp) return res.status(503).json({ error: OFFLINE, code: 'offline' });

  const user = await queryOne<Recoverable>(RECOVERABLE, [username]);
  if (user) {
    res.locals.auditUsername = user.username;
    // Not waited for, and its failure only logged: either would tell that the account exists.
    void sendCodeOnline(user.id, 'recover', user.code_channel, user.code_phone).catch((err: Error) => console.error('[recover] code not sent:', err.message));
  }
  return res.json({ ok: true });
});

/** The code and a new password. It doesn't sign in: a second factor is still asked for at the sign-in that follows. */
router.post('/recover/finish', passwordOnly, rateLimitRedis({ windowSec: 15 * 60, max: 15, keyPrefix: 'recover-finish' }), async (req, res) => {
  const { username, code, password } = (req.body ?? {}) as Record<string, unknown>;
  if (!isUsername(username)) return res.status(400).json({ error: 'Informe o usuário.' });
  const weak = validatePassword(password);
  if (weak) return res.status(400).json({ error: weak });
  const user = await queryOne<Recoverable>(RECOVERABLE, [username]);
  const right = user ? await checkCode(user.id, 'recover', code) : null;
  if (user) res.locals.auditUsername = user.username;
  if (!user || !right || right.phone !== user.code_phone) return res.status(400).json({ error: WRONG_CODE });
  await query(
    `UPDATE users SET password_hash = $1, must_change_password = FALSE, session_version = session_version + 1 WHERE id = $2`,
    [await bcrypt.hash(password as string, 12), user.id]);
  forgetSessionAccount(user.id);
  await recordRightPassword(req.ip, username);
  return res.json({ ok: true });
});

export default router;
