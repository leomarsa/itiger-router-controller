import type { NextFunction, Request, Response } from 'express';
import { queryOne } from '../config/database';
import { toEnglish } from './englishMessages';
import { MESSAGE_FIELDS, toPortuguese } from './portugueseMessages';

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

function translated(value: unknown, fields: ReadonlySet<string>, translate = toEnglish): unknown {
  if (Array.isArray(value)) return value.map((v) => translated(v, fields, translate));
  // Dates and the like keep their own way of becoming JSON.
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return value;
  const text = (v: unknown) => (typeof v === 'string' ? translate(v) : translated(v, fields, translate));
  return Object.fromEntries(Object.entries(value).map(([k, v]) =>
    [k, !fields.has(k) ? translated(v, fields, translate) : Array.isArray(v) ? v.map(text) : text(v)]));
}

/**
 * Our modules write their messages in Portuguese. For a panel in English, the
 * answer's `error` is put in English on its way out. Upstream's modules write
 * theirs in English: for a panel in Portuguese, the fields with messages are
 * put in Portuguese. A caller that isn't the panel says no language and gets
 * the messages as they were written.
 */
export function errorLanguage(req: Request, res: Response, next: NextFunction): void {
  if (requestLanguage(req) === 'en') {
    const json = res.json.bind(res);
    res.json = (body?: unknown) => {
      const error = body && typeof body === 'object' ? (body as Record<string, unknown>).error : undefined;
      return json(typeof error === 'string' ? { ...(body as Record<string, unknown>), error: toEnglish(error) } : body);
    };
  } else if (req.get('x-language') === 'pt-BR') {
    const json = res.json.bind(res);
    res.json = (body?: unknown) => {
      const answer = translated(body, MESSAGE_FIELDS, toPortuguese) as Record<string, unknown>;
      // Only the answer's own `message`: inside lists it is a router's log line.
      return json(answer && typeof answer.message === 'string' ? { ...answer, message: toPortuguese(answer.message) } : answer);
    };
  }
  next();
}

/** The same for other fields, wherever they are in the answer, in the language of the panel that is asking. */
export function fieldLanguage(...names: string[]) {
  const fields = new Set(names);
  return (req: Request, res: Response, next: NextFunction): void => {
    const translate = { en: toEnglish, 'pt-BR': toPortuguese }[req.get('x-language') ?? ''];
    if (translate) {
      const json = res.json.bind(res);
      res.json = (body?: unknown) => json(translated(body, fields, translate));
    }
    next();
  };
}
