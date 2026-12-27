import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';
import { toEnglish } from '../englishMessages';

const SRC = path.join(__dirname, '../..');
/** What isn't a message for the panel, or has its English beside it. */
const ELSEWHERE = new Set(['utils/englishMessages.ts', 'services/whatsapp/messages.ts',
  // What guests on the Wi-Fi read, always in Portuguese.
  'services/guestPortal/texts.ts', 'services/guestPortal/page.ts', 'services/guestPortal/app.ts', 'services/guestPortal/access.ts',
  'services/guestPortal/purchases.ts', 'services/guestPortal/voucherMessage.ts']);
const OWN = [/coordenador\)$/, /^Suporte técnico$/, /suporte\)$/, /^Descrição do que aconteceu\.$/,
  /^<(h1|form)/, /^Até logo$/, /^itiger: página do visitante$/, /^Faça um cadastro rápido para usar a internet\.$/, /^Escolha o que você quer pedir\.$/];

/** Every text with a Portuguese letter in the source, with sample values in its places. */
function portugueseTexts(): [string, string][] {
  const out: [string, string][] = [];
  const read = (file: string) => {
    const visit = (n: ts.Node): void => {
      let text = '';
      if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) text = n.text;
      else if (ts.isTemplateExpression(n)) text = n.head.text + n.templateSpans.map((s, i) => `X${i}${s.literal.text}`).join('');
      if (/[ãõçáéíóúâêôà]/i.test(text) && !/\b(SELECT|UPDATE|INSERT)\b/.test(text) && !OWN.some((r) => r.test(text))) out.push([file, text]);
      ts.forEachChild(n, visit);
    };
    visit(ts.createSourceFile(file, fs.readFileSync(path.join(SRC, file), 'utf8'), ts.ScriptTarget.Latest));
  };
  for (const file of fs.readdirSync(SRC, { recursive: true, encoding: 'utf8' })) {
    if (file.endsWith('.ts') && !file.includes('__tests__') && !ELSEWHERE.has(file)) read(file);
  }
  return out;
}

describe('toEnglish', () => {
  it('knows every Portuguese message in the source', () => {
    const texts = portugueseTexts();
    expect(texts.length).toBeGreaterThan(50);
    expect(texts.filter(([, t]) => toEnglish(t) === t || /[ãõçáéíóúâêôà]/i.test(toEnglish(t)))).toEqual([]);
  });
  it('keeps the values, and translates those that are messages too', () => {
    expect(toEnglish('O serviço api está desligado neste roteador. Para ligar: /ip service enable api'))
      .toBe('The api service is off on this router. To turn it on: /ip service enable api');
    expect(toEnglish('Endereço: no máximo 200 caracteres.')).toBe('Address: 200 characters at most.');
    expect(toEnglish('O túnel não está disponível: O túnel ainda não respondeu.')).toBe("The tunnel isn't available: The tunnel hasn't answered yet.");
    expect(toEnglish('Esse número não tem WhatsApp. Não foi entregue em 24 horas.')).toBe("That number isn't on WhatsApp. It wasn't delivered within 24 hours.");
  });
  it('leaves other text alone', () => {
    for (const t of ['', 'Device not found', 'O túnel', 'não está disponível: x']) expect(toEnglish(t)).toBe(t);
  });
});
