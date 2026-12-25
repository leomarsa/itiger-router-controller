import type { Plugin } from 'vite';

export interface Piece { start: number; end: number; key: string }
export const TEXT_KEYS: Set<string>;
export function normalize(s: string): string;
export function pieces(code: string, id: string, known?: Record<string, string>, texts?: Record<string, string>): Piece[];
/** Upstream's texts in Portuguese, and ours in English. */
export interface Dictionaries { pt?: Record<string, string>; en?: Record<string, string> }
export function translate(code: string, id: string, dictionaries: Dictionaries, brand: string): string;
export default function translatePlugin(dictionaries: Dictionaries, brand: string): Plugin;
