import type { NextFunction, Request, Response } from 'express';
import { queryOne } from '../config/database';
import { toEnglish } from './englishMessages';

export type Language = 'pt-BR' | 'en';
export const isLanguage = (v: unknown): v is Language => v === 'pt-BR' || v === 'en';

/** The company's language: for WhatsApp messages, and accounts that chose none. */
export const LANGUAGE_KEY = 'language_default';

export async function companyLanguage(): Promise<Language> {
  const row = await queryOne<{ value: unknown }>(`SELECT value FROM app_settings WHERE key = $1`, [LANGUAGE_KEY]);
  return isLanguage(row?.value) ? row.value : 'pt-BR';
}

/** The language of the panel that is asking. Other callers don't say, and get what they always got. */
export const requestLanguage = (req: Request): Language => (req.get('x-language') === 'en' ? 'en' : 'pt-BR');

function translated(value: unknown, fields: ReadonlySet<string>): unknown {
  if (Array.isArray(value)) return value.map((v) => translated(v, fields));
  // Dates and the like keep their own way of becoming JSON.
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) =>
    [k, typeof v === 'string' && fields.has(k) ? toEnglish(v) : translated(v, fields)]));
}

/**
 * Our modules write their messages in Portuguese. For a panel in English, the
 * answer's `error` is put in English on its way out.
 */
export function errorLanguage(req: Request, res: Response, next: NextFunction): void {
  if (requestLanguage(req) === 'en') {
    const json = res.json.bind(res);
    res.json = (body?: unknown) => {
      const error = body && typeof body === 'object' ? (body as Record<string, unknown>).error : undefined;
      return json(typeof error === 'string' ? { ...(body as Record<string, unknown>), error: toEnglish(error) } : body);
    };
  }
  next();
}

/** The same for other fields, wherever they are in the answer. */
export function fieldLanguage(...names: string[]) {
  const fields = new Set(names);
  return (req: Request, res: Response, next: NextFunction): void => {
    if (requestLanguage(req) === 'en') {
      const json = res.json.bind(res);
      res.json = (body?: unknown) => json(translated(body, fields));
    }
    next();
  };
}
