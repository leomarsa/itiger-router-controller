import { setDefaultOptions } from 'date-fns';
import { ptBR } from 'date-fns/locale/pt-BR';

/**
 * The panel's language. It is settled once, when the page loads: the build puts
 * both languages in the code (plugins/translate.mjs), many texts are read as
 * the modules load, and so switching reloads the page.
 */
export const LANGUAGES = ['pt-BR', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];
export const isLanguage = (v: unknown): v is Language => LANGUAGES.some((l) => l === v);

/** What this browser showed last, so the page opens in it before the server is asked. */
const KEY = 'itiger-language';

export function storedLanguage(): Language | null {
  try {
    const v = localStorage.getItem(KEY);
    return isLanguage(v) ? v : null;
  } catch {
    return null;
  }
}

export const LANGUAGE: Language = storedLanguage() ?? 'pt-BR';
export const EN = LANGUAGE === 'en';

/** The browser's own variety of English when it has one; day before month otherwise, as in Brazil. */
const browserEnglish = typeof navigator === 'undefined' ? undefined : navigator.languages?.find((l) => /^en\b/i.test(l));
/** For Intl: numbers, dates and sorting. */
export const LOCALE = EN ? browserEnglish ?? 'en-GB' : 'pt-BR';

/** What date-fns writes ("3 minutes ago", "Dec") follows the panel. */
if (!EN) setDefaultOptions({ locale: ptBR });

if (typeof document !== 'undefined') document.documentElement.lang = LANGUAGE;

/** Remember a language and, when it isn't the one on screen, load the page again in it. */
export function showLanguage(language: Language): void {
  try {
    localStorage.setItem(KEY, language);
  } catch { /* no storage: reloading would come back the same */ }
  if (language !== LANGUAGE && storedLanguage() === language) window.location.reload();
}
