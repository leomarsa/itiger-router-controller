/**
 * Puts both languages in the interface while it is built.
 *
 * Upstream's source stays in English, so its updates still merge, and our own
 * modules are written in Portuguese. This swaps the text a person reads for a
 * choice between the two, `EN ? 'Save' : 'Salvar'`, which src/i18n/language.ts
 * settles when the page loads. What counts as text: text between tags, the
 * props and fields listed below, messages given to the functions listed below
 * and, in our modules, any string that is in the English dictionary.
 * It also puts our name where upstream's is. Anything in neither dictionary
 * stays as it is written.
 */
import { parseSync } from 'vite';

/** Props and object fields that hold text for people, never values that code compares. */
export const TEXT_KEYS = new Set([
  'title', 'placeholder', 'label', 'alt', 'aria-label', 'description', 'hint', 'subtitle', 'help', 'helpText', 'tooltip',
  'message', 'text', 'emptyMessage', 'emptyText', 'empty', 'confirmLabel', 'confirmText', 'cancelLabel', 'heading', 'note', 'summary',
  'header', 'headline', 'desc', 'detail', 'caption', 'warning', 'submitLabel', 'blurb', 'why',
]);

const TEXT_CALLS = /^(set\w*(Error|Message|Msg|Notice|Note|Feedback)|confirm|alert|toast|notify|errorMessage|Error)$/;

export const normalize = (s) => s.replace(/\s+/g, ' ').trim();
const ENTITIES = { apos: "'", quot: '"', amp: '&', lt: '<', gt: '>', nbsp: '\u00a0', ldquo: '“', rdquo: '”', rsquo: '’', mdash: '—', rarr: '→' };
const decode = (s) => s.replace(/&(\w+);/g, (m, e) => ENTITIES[e] ?? m);
const wordy = (s) => /\p{L}{2}/u.test(s);

/**
 * Every translatable piece in a file: its place, its key, how to write its
 * text as an expression, and whether that needs braces to stand where it was.
 * `known` holds Portuguese texts that count wherever they are.
 */
export function pieces(code, id, known = {}) {
  const { program, errors } = parseSync(id, code, { lang: 'tsx', sourceType: 'module' });
  if (errors.some((e) => e.severity === 'Error')) return [];
  const out = [];

  // The values an expression can take, when it is shown: `busy ? 'Saving…' : 'Save'`.
  const shown = (n) => {
    if (!n) return;
    switch (n.type) {
      case 'Literal':
        if (typeof n.value === 'string' && wordy(n.value)) {
          out.push({ start: n.start, end: n.end, key: normalize(n.value), write: (t) => JSON.stringify(pad(n.value, t)) });
        }
        break;
      case 'TemplateLiteral': {
        const text = n.quasis.map((q, i) => (i ? `{${i - 1}}` : '') + (q.value.cooked ?? '')).join('');
        if (!wordy(text.replace(/\{\d+\}/g, ''))) break;
        out.push({
          start: n.start, end: n.end, key: normalize(text),
          write: (t, inner) => '`' + pad(text, t).split(/(\{\d+\})/).map((p) => {
            const m = /^\{(\d+)\}$/.exec(p);
            const e = m && n.expressions[Number(m[1])];
            return e ? '${' + inner(e.start, e.end) + '}' : p.replace(/[`\\]|\$(?=\{)/g, '\\$&');
          }).join('') + '`',
        });
        break;
      }
      case 'ConditionalExpression': shown(n.consequent); shown(n.alternate); break;
      case 'LogicalExpression': if (n.operator !== '&&') shown(n.left); shown(n.right); break;
      case 'ParenthesizedExpression': case 'TSAsExpression': case 'TSNonNullExpression': shown(n.expression); break;
      case 'BinaryExpression': if (n.operator === '+') { shown(n.left); shown(n.right); } break;
      default:
    }
  };

  const isKnown = (n) => {
    if (n.type === 'Literal') return typeof n.value === 'string' && Object.hasOwn(known, normalize(n.value));
    return Object.hasOwn(known, normalize(n.quasis.map((q, i) => (i ? `{${i - 1}}` : '') + (q.value.cooked ?? '')).join('')));
  };

  const walk = (n, parent) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { for (const c of n) walk(c, parent); return; }
    if (typeof n.type !== 'string') return;
    switch (n.type) {
      // Module names and types are never shown.
      case 'ImportDeclaration': case 'TSLiteralType': case 'TSTypeLiteral': return;
      case 'Literal': case 'TemplateLiteral':
        if (parent?.type !== 'JSXAttribute' && isKnown(n)) shown(n);
        break;
      case 'JSXText':
        if (wordy(n.value)) out.push({ start: n.start, end: n.end, key: normalize(decode(n.value)), braces: true, write: (t) => jsxText(n.value, t) });
        break;
      case 'JSXExpressionContainer':
        if (parent?.type === 'JSXElement' || parent?.type === 'JSXFragment') shown(n.expression);
        break;
      case 'JSXAttribute':
        if (n.name.type === 'JSXIdentifier' && TEXT_KEYS.has(n.name.name) && n.value) {
          if (n.value.type === 'Literal') {
            if (wordy(n.value.value)) out.push({ start: n.value.start, end: n.value.end, key: normalize(n.value.value), braces: true, write: (t) => JSON.stringify(t) });
          } else shown(n.value.expression);
        } else if (n.value?.type === 'Literal' && isKnown(n.value)) {
          out.push({ start: n.value.start, end: n.value.end, key: normalize(n.value.value), braces: true, write: (t) => JSON.stringify(t) });
        }
        break;
      case 'Property': {
        const k = n.key.type === 'Identifier' ? n.key.name : n.key.value;
        if (!n.computed && TEXT_KEYS.has(k) && parent?.type === 'ObjectExpression') shown(n.value);
        break;
      }
      case 'BinaryExpression':
        // `tab.label !== 'My Account'` compares with text that was translated too.
        if (/^[!=]==?$/.test(n.operator) && n.left.type === 'MemberExpression' && TEXT_KEYS.has(n.left.property.name)) shown(n.right);
        break;
      case 'VariableDeclarator':
        // Tables of names, such as `const EVENT_LABEL = { offline: 'Offline' }`.
        if (n.id.type === 'Identifier' && /(LABEL|TITLE)S?$/.test(n.id.name)) {
          const init = n.init?.type === 'TSAsExpression' ? n.init.expression : n.init;
          if (init?.type === 'ObjectExpression') for (const p of init.properties) if (p.type === 'Property') shown(p.value);
        }
        break;
      case 'CallExpression': case 'NewExpression': {
        const c = n.callee.type === 'MemberExpression' ? n.callee.property : n.callee;
        if (c.type === 'Identifier' && TEXT_CALLS.test(c.name)) for (const a of n.arguments) shown(a);
        break;
      }
      default:
    }
    for (const k in n) {
      if (k === 'type' || k === 'start' || k === 'end' || (k === 'key' && n.type === 'Property' && !n.computed)) continue;
      walk(n[k], n);
    }
  };
  walk(program, null);
  const seen = new Set();
  return out.filter((p) => !seen.has(p.start) && seen.add(p.start)).sort((a, b) => a.start - b.start || b.end - a.end);
}

/** Keep the spaces at the ends: they part a word from what comes next. */
function pad(original, text) {
  return /^\s*/.exec(original)[0] + text + /\s*$/.exec(original)[0];
}

/** JSX drops white space that holds a line break, and keeps the rest. */
function jsxText(original, text) {
  const lead = /^\s*/.exec(original)[0];
  const tail = /\s*$/.exec(original)[0];
  return JSON.stringify((lead.includes('\n') ? '' : lead) + text + (tail.includes('\n') ? '' : tail));
}

const UPSTREAM_NAME = /mikrotik manager/gi;
/** The name the choice goes by in every file. */
const FLAG = '__itigerEn';

/** `pt` has upstream's English texts in Portuguese, `en` has our Portuguese ones in English. */
export function translate(code, id, { pt = {}, en = {} }, brand) {
  const list = pieces(code, id, en);
  const own = (dictionary, key) => (Object.hasOwn(dictionary, key) ? dictionary[key] : key).replace(UPSTREAM_NAME, brand);
  let used = false;
  const inner = (from, to) => {
    let s = '';
    let at = from;
    for (const p of list) {
      if (p.start < at || p.end > to) continue;
      const inPt = own(pt, p.key);
      const inEn = own(en, p.key);
      if (inPt === p.key && inEn === p.key) continue;
      let text = p.write(inPt, inner);
      if (inEn !== inPt) {
        used = true;
        text = `(${FLAG} ? ${p.write(inEn, inner)} : ${text})`;
      }
      s += code.slice(at, p.start) + (p.braces ? `{${text}}` : text);
      at = p.end;
    }
    return s + code.slice(at, to);
  };
  const out = inner(0, code.length);
  return used ? `import { EN as ${FLAG} } from '@/i18n/language';${out}` : out;
}

export default function translatePlugin(dictionaries, brand) {
  return {
    name: 'itiger-translate',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?')[0];
      if (!/\/src\/.*\.tsx?$/.test(file) || /\.test\.tsx?$/.test(file)) return null;
      return { code: translate(code, file, dictionaries, brand), map: null };
    },
  };
}
