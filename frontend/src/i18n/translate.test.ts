import { describe, expect, it } from 'vitest';
import { translate } from '../../plugins/translate.mjs';

const d = {
  Save: 'Salvar', 'Saving…': 'Salvando…', "Couldn't load": 'Não foi possível carregar', 'Delete {0}?': 'Excluir {0}?',
  '{0} of {1}': '{1}, sendo {0}', device: 'equipamento', Overview: 'Visão geral', online: 'conectado',
};
const t = (code: string) => translate(code, 'x.tsx', d, 'iTiger');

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
  it('follows a label into a comparison with it', () => {
    expect(t("x.label === 'Overview'")).toBe('x.label === "Visão geral"');
  });
  it('puts our name in, also in text without a translation', () => {
    expect(t('<b>About MikroTik Manager here</b>')).toBe('<b>{"About iTiger here"}</b>');
  });
});
