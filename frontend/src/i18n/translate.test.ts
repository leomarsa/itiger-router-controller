import { describe, expect, it } from 'vitest';
import { pieces, translate } from '../../plugins/translate.mjs';
import en from './en.json';
import ptBR from './pt-BR.json';

const d = {
  Save: 'Salvar', 'Saving…': 'Salvando…', "Couldn't load": 'Não foi possível carregar', 'Delete {0}?': 'Excluir {0}?',
  '{0} of {1}': '{1}, sendo {0}', device: 'equipamento', Overview: 'Visão geral', online: 'conectado',
};
const build = (code: string, own = {}) => translate(code, 'x.tsx', { pt: d, en: own }, 'iTiger');
/** What the panel in Portuguese or in English makes of it: the other language's side is dropped. */
const side = (code: string, english: boolean) => {
  let s = code.replace(/^import \{ EN as __itigerEn \} from '@\/i18n\/language';/, '');
  const one = /\(__itigerEn \? ("(?:[^"\\]|\\.)*"|`[^`]*`) : ("(?:[^"\\]|\\.)*"|`[^`]*`)\)/;
  while (one.test(s)) s = s.replace(one, (_m, e: string, p: string) => (english ? e : p));
  return s;
};
const t = (code: string) => side(build(code), false);

describe('translate', () => {
  it('translates text between tags and keeps the spaces that matter', () => {
    expect(t('<b>Save</b>')).toBe('<b>{"Salvar"}</b>');
    expect(t('<b>{n} device {m}</b>')).toBe('<b>{n}{" equipamento "}{m}</b>');
    expect(t('<b>\n  Save\n</b>')).toBe('<b>{"Salvar"}</b>');
    expect(t('<b>Couldn&apos;t load</b>')).toBe('<b>{"Não foi possível carregar"}</b>');
  });
  it('translates each value a shown expression can take', () => {
    expect(t("<b>{busy ? 'Saving…' : 'Save'}</b>")).toBe('<b>{busy ? "Salvando…" : "Salvar"}</b>');
  });
  it('moves the values of a template with its text', () => {
    expect(t('<b title={`${a} of ${b}`} />')).toBe('<b title={`${b}, sendo ${a}`} />');
    expect(t("setError(`Delete ${x ? 'a' : b}?`)")).toBe("setError(`Excluir ${x ? 'a' : b}?`)");
  });
  it('leaves values that code compares or sends', () => {
    for (const c of ["if (s === 'online') go('online')", "api.post('/x', { status: 'online' })", "<b className=\"device\" />"]) expect(t(c)).toBe(c);
  });
  it('translates tables of names', () => {
    expect(t("const EVENT_LABEL = { a: 'online' } as const;")).toBe('const EVENT_LABEL = { a: "conectado" } as const;');
    expect(t("const STATES = { a: 'online' };")).toBe("const STATES = { a: 'online' };");
  });
  it('translates the values inside a shown template', () => {
    expect(t("<b title={`${busy ? 'Saving…' : 'Save'} of ${b}`} />")).toBe('<b title={`${b}, sendo ${busy ? "Salvando…" : "Salvar"}`} />');
  });
  it('translates capitalized words and phrases that no code compares', () => {
    expect(t("const all = ['Overview', 'Save'];")).toBe('const all = ["Visão geral", "Salvar"];');
    expect(t("const all = ['Overview']; if (x === 'Overview') go();")).toBe("const all = ['Overview']; if (x === 'Overview') go();");
    expect(t("const all = ['online', 'device'];")).toBe("const all = ['online', 'device'];");
  });
  it('translates the names given to field helpers, not their keys', () => {
    expect(t("field('Overview', 'Save')")).toBe('field("Visão geral", "Salvar")');
    expect(t("field('device', 'Save')")).toBe("field('device', \"Salvar\")");
  });
  it('prefers the entry for the file, which counts anywhere in it', () => {
    const own = (id: string) => side(translate("<b>{v.off ? 'x' : 'on'} Save</b>", id, { pt: { ...d, on: 'em', 'Card#on': 'ligado', 'Card#Save': 'Guardar' }, en: {} }, 'iTiger'), false);
    expect(own('src/Card.tsx')).toBe('<b>{v.off ? \'x\' : "ligado"}{" Guardar"}</b>');
    expect(own('src/Other.tsx')).toBe('<b>{v.off ? \'x\' : "em"}{" Salvar"}</b>');
  });
  it('follows a label into a comparison with it', () => {
    expect(t("x.label === 'Overview'")).toBe('x.label === "Visão geral"');
  });
  it('puts our name in, also in text without a translation', () => {
    expect(t('<b>About MikroTik Manager here</b>')).toBe('<b>{"About iTiger here"}</b>');
  });
});

describe('both languages', () => {
  const own = { Salvar: 'Save', 'há {0}': 'for {0}', Conectado: 'Connected' };
  it('keeps the source for English, and says where the choice comes from', () => {
    const code = "<b title=\"Save\">{busy ? 'Saving…' : 'Save'}</b>";
    expect(build(code)).toMatch(/^import \{ EN as __itigerEn \}/);
    expect(side(build(code), true)).toBe('<b title={"Save"}>{busy ? "Saving…" : "Save"}</b>');
  });
  it('puts our Portuguese texts in English wherever they are', () => {
    for (const [code, english] of [
      ["row('Salvar')", 'row("Save")'], ['<Tile name="Conectado" />', '<Tile name={"Connected"} />'],
      ["const N = { online: 'Conectado' }", 'const N = { online: "Connected" }'], ['x = ` há ${since}`', 'x = ` for ${since}`'],
    ]) {
      expect(side(build(code!, own), true)).toBe(english);
      expect(side(build(code!, own), false).replace(/"/g, "'").replace(/=\{('[^']*')\}/, '=$1')).toBe(code!.replace(/"/g, "'"));
    }
  });
  it('leaves names of fields, types and modules', () => {
    for (const c of ["const C = { 'Conectado': 1 }", "type A = 'Conectado'", "import a from 'Conectado'", 'const a = 1']) expect(build(c, own)).toBe(c);
  });
});

describe('the dictionaries', () => {
  const sources = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.ts'], { eager: true, query: '?raw', import: 'default' });
  const values = (s: string) => [...new Set(s.match(/\{\d\}/g))].sort();

  it('have English for every text of ours with a Portuguese letter', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(200);
    const missing = Object.entries(sources).flatMap(([file, code]) => pieces(code, file.replace(/^\.\.\//, ''), en)
      .filter((p) => /[ãõçáéíóúâêô]/i.test(p.key) && !(p.key in en)).map((p) => `${file}: ${p.key}`));
    // The language's own name stays in its language.
    expect(missing.filter((m) => !m.endsWith('Português (Brasil)'))).toEqual([]);
    // Strings that aren't known as shown text: a new one needs its English too.
    const loose = Object.entries(sources).flatMap(([file, code]) => [...code.matchAll(/'((?:[^'\\\n]|\\.)*[ãõçáéíóúâêô](?:[^'\\\n]|\\.)*)'/gi)]
      .map((m) => m[1]!).filter((x) => !(x in en)).map((x) => `${file}: ${x}`));
    expect(loose.filter((m) => !/Português \(Brasil\)|Novidades: |Correções: /.test(m))).toEqual([]);
  });
  it('never invent a value', () => {
    for (const [from, to] of [...Object.entries(ptBR), ...Object.entries(en)]) {
      for (const v of values(to)) expect(values(from), from).toContain(v);
    }
  });
});
