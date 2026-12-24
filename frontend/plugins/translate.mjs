/**
 * Translates the interface while it is built.
 *
 * The source stays in English, as upstream writes it, so its updates still
 * merge. This swaps the text a person reads for its entry in a dictionary:
 * text between tags, the props and fields listed below, and messages given to
 * the functions listed below. It also puts our name where upstream's is.
 * Anything not in the dictionary stays in English.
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
const wordy = (s) => /[A-Za-z]{2}/.test(s);

/** Every translatable piece in a file: its place, its key and how to write it back. */
export function pieces(code, id) {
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

  const walk = (n, parent) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { for (const c of n) walk(c, parent); return; }
    if (typeof n.type !== 'string') return;
    switch (n.type) {
      case 'JSXText':
        if (wordy(n.value)) out.push({ start: n.start, end: n.end, key: normalize(decode(n.value)), write: (t) => jsxText(n.value, t) });
        break;
      case 'JSXExpressionContainer':
        if (parent?.type === 'JSXElement' || parent?.type === 'JSXFragment') shown(n.expression);
        break;
      case 'JSXAttribute':
        if (n.name.type === 'JSXIdentifier' && TEXT_KEYS.has(n.name.name) && n.value) {
          if (n.value.type === 'Literal') {
            if (wordy(n.value.value)) out.push({ start: n.value.start, end: n.value.end, key: normalize(n.value.value), write: (t) => `{${JSON.stringify(t)}}` });
          } else shown(n.value.expression);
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
    for (const k in n) if (k !== 'type' && k !== 'start' && k !== 'end') walk(n[k], n);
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
  return `{${JSON.stringify((lead.includes('\n') ? '' : lead) + text + (tail.includes('\n') ? '' : tail))}}`;
}

const UPSTREAM_NAME = /mikrotik manager/gi;

export function translate(code, id, dictionary, brand) {
  const list = pieces(code, id);
  const inner = (from, to) => {
    let s = '';
    let at = from;
    for (const p of list) {
      if (p.start < at || p.end > to) continue;
      const own = Object.hasOwn(dictionary, p.key) ? dictionary[p.key] : p.key;
      const t = own.replace(UPSTREAM_NAME, brand);
      if (t === p.key) continue;
      s += code.slice(at, p.start) + p.write(t, inner);
      at = p.end;
    }
    return s + code.slice(at, to);
  };
  return inner(0, code.length);
}

export default function translatePlugin(dictionary, brand) {
  return {
    name: 'itiger-translate',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?')[0];
      if (!/\/src\/.*\.tsx?$/.test(file) || /\.test\.tsx?$/.test(file)) return null;
      return { code: translate(code, file, dictionary, brand), map: null };
    },
  };
}
