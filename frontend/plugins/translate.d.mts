import type { Plugin } from 'vite';

export interface Piece { start: number; end: number; key: string }
export const TEXT_KEYS: Set<string>;
export function normalize(s: string): string;
export function pieces(code: string, id: string): Piece[];
export function translate(code: string, id: string, dictionary: Record<string, string>, brand: string): string;
export default function translatePlugin(dictionary: Record<string, string>, brand: string): Plugin;
