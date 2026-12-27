/**
 * Voucher codes: a hotspot user whose name is the code and whose password is
 * empty, so the name itself is the credential. Read-only accounts see that a
 * voucher exists and what became of it, never its code.
 */
import type { Request, Response, NextFunction } from 'express';
import { randomBytes } from 'crypto';
import { canSeeDeviceSecrets, SECRET_MASK } from './redactSecrets';

/** Human-friendly: no ambiguous chars (0/O, 1/I/L). */
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_IN_TEXT = /(?<![A-Za-z0-9-])[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}(?![A-Za-z0-9-])/g;

/** Whether a hotspot login is one of our codes: then the name alone lets anyone in. */
export const isVoucherCode = (name: string): boolean => /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/.test(name);

export function generateCode(len = 8): string {
  const n = CODE_CHARS.length;
  // Rejection sampling: discard bytes at or above the largest multiple of n so
  // the modulo is uniform (avoids the slight bias of a raw byte % n).
  const limit = Math.floor(256 / n) * n;
  let out = '';
  while (out.length < len) {
    for (const b of randomBytes(len)) {
      if (b < limit) {
        out += CODE_CHARS[b % n];
        if (out.length === len) break;
      }
    }
  }
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}

export const isVoucher = (user: Record<string, string>): boolean => (user['comment'] || '').startsWith('voucher');

/** Text with every voucher code in it masked. */
export const maskCodes = (text: string): string => text.replace(CODE_IN_TEXT, SECRET_MASK);

function maskDeep(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return maskCodes(value);
  if (depth > 20 || value === null || typeof value !== 'object' || value instanceof Date) return value;
  if (Array.isArray(value)) return value.map((v) => maskDeep(v, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, maskDeep(v, depth + 1)]));
}

/**
 * Router middleware: for anyone who may not see device secrets, mask voucher
 * codes in every JSON answer. The router's log names the code at each login,
 * so the pages that show the log need it as much as the voucher list does.
 */
export function maskVouchersForReadOnly(req: Request, res: Response, next: NextFunction): void {
  if (canSeeDeviceSecrets(req.user)) return next();
  const send = res.json.bind(res);
  res.json = ((body: unknown) => send(maskDeep(body))) as Response['json'];
  next();
}
