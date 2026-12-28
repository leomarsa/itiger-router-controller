import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import type { Plan } from '../hotspotPlans';
import { formatDocument, supportWhatsapp, type PortalConfig, type Template } from './config';
import type { Purchase } from './purchases';

/**
 * The guests' page: four looks, one set of steps. Everything a person typed is
 * escaped, the style carries a nonce, and the only script is SCRIPT below.
 */
export const esc = (v: unknown): string => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="iTiger"> <rect width="64" height="64" rx="14" fill="#F97316"/> <g fill="#1C1917"> <path d="M32 6c2 5 2 9 0 14-2-5-2-9 0-14zM21 8c4 3 6 7 6 12-4-3-6-7-6-12zM43 8c0 5-2 9-6 12 0-5 2-9 6-12z"/> <path d="M4 26c6-1 10 1 13 4-5 1-9 0-13-4zM5 38c5-2 9-1 12 1-4 2-8 2-12-1zM60 26c-6-1-10 1-13 4 5 1 9 0 13-4zM59 38c-5-2-9-1-12 1 4 2 8 2 12-1z"/> </g> <rect x="18" y="27" width="28" height="20" rx="5" fill="#fff"/> <circle cx="26" cy="35" r="3" fill="#1C1917"/><circle cx="38" cy="35" r="3" fill="#1C1917"/> <path d="M29 41h6l-3 3z" fill="#1C1917"/> <path d="M23 47v7M32 47v9M41 47v7" stroke="#1C1917" stroke-width="3" stroke-linecap="round"/> </svg>`;
export const TIGER = `data:image/svg+xml;base64,${Buffer.from(LOGO).toString('base64')}`;

/** Fonts are served from here: before logging in, a guest reaches no other site. */
const FONTS = {
  lora: ['Lora', 600], 'figtree-400': ['Figtree', 400], 'figtree-600': ['Figtree', 600],
  'bricolage-500': ['Bricolage Grotesque', 500], 'bricolage-800': ['Bricolage Grotesque', 800],
  'condensed-700': ['Barlow Condensed', 700], 'condensed-800': ['Barlow Condensed', 800],
  'barlow-400': ['Barlow', 400], 'barlow-600': ['Barlow', 600],
  'geist-400': ['Geist', 400], 'geist-600': ['Geist', 600],
} as const;
type FontKey = keyof typeof FONTS;
const files = new Map<string, Buffer>();

export function fontFile(key: string): Buffer | null {
  const font = new Map<string, readonly [string, number]>(Object.entries(FONTS)).get(key);
  if (!font) return null;
  let file = files.get(key);
  if (!file) {
    const pkg = font[0].toLowerCase().replace(/ /g, '-');
    file = readFileSync(join(dirname(require.resolve(`@fontsource/${pkg}/package.json`)), 'files', `${pkg}-latin-${font[1]}-normal.woff2`));
    files.set(key, file);
  }
  return file;
}

interface Look {
  dark: boolean; fonts: FontKey[]; body: string; head: string; strong: number;
  bg: string; ink: string; soft: string; line: string; field: string; radius: number;
  accent: string; onAccent: string; link: string; bad: string; css: string;
}

const LOOKS: Record<Template, Look> = {
  pousada: {
    dark: false, fonts: ['lora', 'figtree-400', 'figtree-600'], body: 'Figtree', head: '600 30px/1.15 Lora,Georgia,serif', strong: 600,
    bg: '#fff', ink: '#17302a', soft: '#48615a', line: '#7f9a92', field: '#fff', radius: 10, accent: '#2f6557', onAccent: '#fff', link: '#2f6557', bad: '#b42318',
    css: '.hero{height:270px;position:relative;background:#cfe4ea}.hero>svg{position:absolute;inset:0;width:100%;height:100%}.hero .brand{position:absolute;left:20px;top:20px;max-width:calc(100% - 40px);padding:8px 14px 8px 8px;border-radius:12px;background:#fff;color:#17302a}.brand{font:600 19px/1.2 Lora,Georgia,serif}.page:not(.step1) .top{background:#cfe4ea;color:#17302a}',
  },
  comercio: {
    dark: false, fonts: ['bricolage-500', 'bricolage-800'], body: 'Bricolage Grotesque', head: '800 32px/1.06 Bricolage Grotesque,system-ui,sans-serif', strong: 800,
    bg: '#fff', ink: '#1b1b1b', soft: '#555', line: '#8a8a84', field: '#fff', radius: 14, accent: '#1b1b1b', onAccent: '#fff', link: '#b52b18', bad: '#b42318',
    css: 'body{font-weight:500}.brand{font-size:22px;font-weight:800}.offer{margin:0 14px;padding:20px;border-radius:22px;background:#c8321c;color:#fff;display:flex;align-items:center;gap:12px;font-size:27px;line-height:1.08;font-weight:800}.offer span{flex:1;overflow-wrap:anywhere}.offer svg{flex:none;width:112px;height:112px}.step2 .top{margin:14px 14px 0;padding:12px 14px;border-radius:18px;background:#c8321c;color:#fff}',
  },
  evento: {
    dark: true, fonts: ['condensed-700', 'condensed-800', 'barlow-400', 'barlow-600'], body: 'Barlow', head: '700 34px/1.04 Barlow Condensed,sans-serif', strong: 600,
    bg: '#170b16', ink: '#fff', soft: '#d9c7d6', line: '#8b6a86', field: '#241322', radius: 6, accent: '#ffb21a', onAccent: '#170b16', link: '#ffb21a', bad: '#ff9d8f',
    css: '.hero{min-height:300px;position:relative;background:#3a1230;overflow:hidden}.hero>svg{position:absolute;inset:0;width:100%;height:100%}.hero .brand{position:absolute;left:22px;top:22px;max-width:calc(100% - 44px)}.big{position:absolute;left:22px;right:22px;top:82px;margin:0;font:800 56px/.88 Barlow Condensed,Impact,sans-serif;text-transform:uppercase;overflow-wrap:anywhere}.brand{font:700 25px/1 Barlow Condensed,sans-serif}.step2 .top{background:#3a1230}.step2 h1{font:800 42px/.96 Barlow Condensed,sans-serif;text-transform:uppercase}.main{font:700 22px Barlow Condensed,sans-serif}',
  },
  minimalista: {
    dark: true, fonts: ['geist-400', 'geist-600'], body: 'Geist', head: '400 36px/1.08 Geist,system-ui,sans-serif', strong: 600,
    bg: '#101316', ink: '#f2f4f5', soft: '#a9b2b9', line: '#5c666e', field: '#181c20', radius: 10, accent: '#f2f4f5', onAccent: '#101316', link: '#7cc4ff', bad: '#ff9d8f',
    css: '.brand{font-size:20px;font-weight:600}.step1 .top{padding-bottom:40px}',
  },
};

const SCENE = `<svg aria-hidden="true" viewBox="0 0 390 330" preserveAspectRatio="xMidYMid slice"><rect width="390" height="330" fill="#cfe4ea"/><circle cx="292" cy="92" r="34" fill="#fff3d1"/><path d="M0 176 L58 120 L96 142 L148 88 L206 150 L250 118 L318 168 L390 126 V330 H0Z" fill="#8fb6bd"/><path d="M0 214 C60 178 120 196 178 184 S310 164 390 200 V330 H0Z" fill="#4f8a7c"/><path d="M0 262 C90 232 170 268 252 246 S350 236 390 250 V330 H0Z" fill="#2f6557"/><path d="M218 214 L262 180 L306 214Z" fill="#a5482f"/><path d="M226 214h72v42h-72z" fill="#fbf6ea"/><path d="M254 228h17v28h-17z" fill="#6d3423"/><path d="M235 224h12v12h-12zM278 224h12v12h-12z" fill="#f3c96b"/><path d="M62 262 L80 196 L98 262ZM92 270 L106 218 L120 270ZM330 258 L346 200 L362 258Z" fill="#1f4a40"/></svg>`;
const CUP = `<svg aria-hidden="true" viewBox="0 0 150 150"><circle cx="75" cy="75" r="72" fill="#ffd23f"/><path d="M38 62h64v26a28 28 0 0 1-28 28h-8a28 28 0 0 1-28-28z" fill="#fff"/><path d="M102 70h8a13 13 0 0 1 0 26h-9" fill="none" stroke="#fff" stroke-width="8"/><ellipse cx="70" cy="62" rx="32" ry="8" fill="#6b2d14"/><path d="M58 48c-6-8 6-12 0-20M74 48c-6-8 6-12 0-20" fill="none" stroke="#c8321c" stroke-width="5" stroke-linecap="round"/></svg>`;
const STAGE = ((): string => {
  const beams = [[60, 150, 250, '#ff7a1a', .55], [330, 130, 240, '#ffb21a', .45], [195, 20, 110, '#e2365b', .45], [195, 290, 380, '#e2365b', .45]]
    .map(([x, a, b, c, o]) => `<path d="M${x} -10 L${a} 300 L${b} 300Z" fill="${c}" opacity="${o}"/>`).join('');
  const crowd = [[12, 262], [50, 254], [88, 264], [126, 252], [164, 262], [202, 254], [240, 264], [278, 252], [316, 262], [354, 254], [388, 264]]
    .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="13"/><rect x="${x - 17}" y="${y + 11}" width="34" height="60" rx="15"/>`).join('');
  return `<svg aria-hidden="true" viewBox="0 0 390 330" preserveAspectRatio="xMidYMax slice">${beams}<g fill="#170b16">${crowd}</g><path d="M50 262 L38 214M126 258 L142 206M278 258 L266 204M354 260 L368 212" stroke="#170b16" stroke-width="10" stroke-linecap="round"/></svg>`;
})();

/** Black or white, whichever reads better on the chosen button color. */
export function textOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(color.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#111' : '#fff';
}

function css(c: PortalConfig, fontUrl: (key: string) => string): string {
  const k = LOOKS[c.template];
  const accent = c.color || k.accent;
  const faces = k.fonts.map((f) => {
    // eslint-disable-next-line security/detect-object-injection -- f comes from the fixed lists above
    const [family, weight] = FONTS[f];
    return `@font-face{font-family:"${family}";font-weight:${weight};font-display:swap;src:url(${fontUrl(f)}) format("woff2")}`;
  }).join('');
  return `${faces}*{box-sizing:border-box}html{color-scheme:${k.dark ? 'dark' : 'light'}}body{margin:0;background:${k.bg};color:${k.ink};font:16px/1.45 "${k.body}",system-ui,sans-serif}
.page{max-width:460px;min-height:100vh;min-height:100dvh;margin:0 auto;display:flex;flex-direction:column}[hidden]{display:none!important}
.top{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px 22px;font-size:14px}.brand{display:flex;align-items:center;gap:14px;min-width:0;max-width:100%}.brand span{min-width:0;overflow-wrap:break-word}.brand img{flex:none;height:42px;width:auto;max-width:150px;object-fit:contain;display:block}
.in{flex:1;display:flex;flex-direction:column;gap:14px;padding:22px 22px 20px}h1{margin:0;font:${k.head};overflow-wrap:anywhere}p{margin:0}.soft{color:${k.soft}}.small{font-size:14px}.push{margin-top:auto}
label{display:block;margin-bottom:5px;font-size:14px;font-weight:${k.strong}}input,textarea,select{width:100%;min-height:48px;padding:0 13px;border:1.5px solid ${k.line};border-radius:${k.radius}px;background:${k.field};color:${k.ink};font:inherit}textarea{padding:10px 13px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:10px}.two>div{min-width:0}.check{display:flex;gap:10px;margin:0;font-weight:400;font-size:14px;line-height:1.4}.check input{width:22px;min-height:22px;height:22px;flex:none;margin:0;accent-color:${k.dark ? k.link : accent}}
button,.button{width:100%;min-height:56px;padding:10px 16px;border-radius:${k.radius}px;border:1.5px solid ${k.line};background:transparent;color:${k.ink};font:inherit;font-size:17px;font-weight:${k.strong};text-align:center;text-decoration:none;cursor:pointer}.main{border-color:${accent};background:${accent};color:${c.color ? textOn(c.color) : k.onAccent}}button:disabled{opacity:.6;cursor:default}.plain{min-height:44px;border:0;color:${k.link};font-size:15px}
a{color:${k.link}}:focus-visible{outline:3px solid ${k.link};outline-offset:2px}.bad{color:${k.bad};font-size:14px}.box{padding:12px 14px;border:1.5px solid ${k.bad};border-radius:${k.radius}px}input[aria-invalid=true]{border-color:${k.bad}}
.plan,.sum{display:flex;align-items:center;justify-content:space-between;gap:14px;text-align:left}.plan>span,.sum>span{min-width:0;overflow-wrap:anywhere}.plan span span,.sum span span{display:block;font-weight:400}.plan>b,.sum>b{white-space:nowrap}.sum{padding:12px 14px;border:1.5px solid ${k.line};border-radius:${k.radius}px}a.button{display:flex;align-items:center;justify-content:center}
#pix{font:13px/1.4 ui-monospace,monospace;overflow-wrap:anywhere}.qr{margin-top:12px;padding:8px;border-radius:${k.radius}px;background:#fff}.qr svg{display:block;width:100%;max-width:280px;margin:0 auto}summary{min-height:44px;padding:10px 0;cursor:pointer}.code{font:700 30px/1.2 ui-monospace,monospace;letter-spacing:.06em;text-align:center}#pedir p{margin-top:10px}#pedir .on{margin-bottom:14px}.on{padding:12px 14px;border:1.5px solid ${accent};border-radius:${k.radius}px}.test{padding:8px 22px;background:#ffd23f;color:#1b1b1b;font-size:14px;text-align:center}
.text{white-space:pre-line;overflow-wrap:anywhere}@media(max-width:330px){.two{grid-template-columns:1fr}}${k.css}`;
}

export interface PageOptions {
  nonce: string; logo: string | null;
  /** /w/<id>, or '' in a preview, where nothing is clicked. */
  base: string;
  fontUrl: (key: string) => string;
}

function frame(c: PortalConfig, o: PageOptions, title: string, body: string, script: boolean): string {
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(title)}</title><style nonce="${o.nonce}">${css(c, o.fontUrl)}</style></head><body>${body}${script ? `<script src="/estatico/visitante.js?v=${scriptVersion()}" defer></script>` : ''}</body></html>`;
}

const brand = (c: PortalConfig, o: PageOptions): string => `<span class="brand"><img src="${o.logo ?? TIGER}" alt="">${c.brand ? `<span>${esc(c.brand)}</span>` : ''}</span>`;

function hero(c: PortalConfig, o: PageOptions): string {
  const b = brand(c, o);
  switch (c.template) {
    case 'pousada': return `<div class="hero">${SCENE}${b}</div>`;
    case 'evento': return `<div class="hero">${STAGE}${b}${c.highlight ? `<p class="big">${esc(c.highlight)}</p>` : ''}</div>`;
    case 'comercio': return `<header class="top">${b}</header>${c.highlight ? `<section class="offer"><span>${esc(c.highlight.replace(/R\$ (?=\d)/g, 'R$\u00a0'))}</span>${CUP}</section>` : ''}`;
    default: return `<header class="top">${b}</header>`;
  }
}

/** Minutes as people say them: 30 minutos, 2 horas, 1 dia. */
export function duration(minutes: number): string {
  const [n, one, many] = minutes % 1440 === 0 ? [minutes / 1440, 'dia', 'dias'] : minutes % 60 === 0 ? [minutes / 60, 'hora', 'horas'] : [minutes, 'minuto', 'minutos'];
  return `${n} ${n === 1 ? one : many}`;
}

const ERRORS: [RegExp, string][] = [
  [/uptime|traffic|limit reached|expired|disabled|no more/i, 'O tempo deste código terminou, ou ele já está em uso em outro aparelho.'],
  [/invalid|password|not found|unknown|incorrect/i, 'Código não encontrado. Confira as letras e os números.'],
];
/** What the router said, in our words: its text comes in the address and is never shown. */
export const loginError = (raw: unknown): string =>
  (typeof raw !== 'string' || !raw.trim() ? '' : ERRORS.find(([re]) => re.test(raw))?.[1] ?? 'Não foi possível entrar. Tente de novo.');

export const money = (cents: number): string => `R$\u00a0${Math.floor(cents / 100)},${String(cents % 100).padStart(2, '0')}`;
type Shown = Pick<Plan, 'name' | 'minutes' | 'down_mbps' | 'up_mbps' | 'max_devices'> & { use_within_minutes?: number | null };
export const offered = (p: Shown): string =>
  [duration(p.minutes), p.down_mbps && `${p.down_mbps}/${p.up_mbps} Mbps`, p.max_devices === 1 ? '1 aparelho' : `${p.max_devices} aparelhos`].filter(Boolean).join(' · ');
/** Keeps "2 horas" and "1 aparelho" on one line on a narrow phone. */
const together = (text: string): string => esc(text).replace(/(\d) (?=[a-zA-Z])/g, '$1&nbsp;');
export const deadline = (minutes: number): string => (minutes === 1440 ? '24 horas' : duration(minutes));
/** How the minutes count, in one line, beside the price. */
const countsShort = (p: Shown): string =>
  (p.use_within_minutes ? `Conta por uso, em até ${deadline(p.use_within_minutes)} depois da ativação` : 'Conta desde a ativação');

/** How the plan's minutes count, in full: said on the purchase, before paying, and with the code. */
export const howItCounts = (p: { max_devices: number; use_within_minutes?: number | null }): string => (p.use_within_minutes
  ? `O tempo só passa enquanto você está conectado. Se desconectar, ele para. Use tudo em até ${deadline(p.use_within_minutes)} depois do primeiro acesso.${p.max_devices > 1 ? ' O tempo de todos os aparelhos é somado.' : ''}`
  : 'O tempo corre sem parar desde o primeiro acesso, mesmo desconectado.');

export interface GuestState {
  registered: boolean; error: string; step?: 1 | 2;
  /** This registration has the e-mail a purchase needs. */
  email?: boolean;
  plans?: Pick<Plan, 'id' | 'name' | 'price_cents' | 'minutes' | 'down_mbps' | 'up_mbps' | 'use_within_minutes' | 'max_devices'>[];
  /** What this person bought, or is paying. */
  sale?: Pick<Purchase, 'public_id' | 'status' | 'plan'> | null;
}

export function guestPage(c: PortalConfig, o: PageOptions, s: GuestState): string {
  const plans = s.plans ?? [];
  const typed = c.voucher || c.pix;
  const only = c.free && !typed;
  const help = supportWhatsapp(c);
  const code = `<div><label for="codigo">Código de acesso</label><input id="codigo" name="codigo" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="64"></div>`;
  const address = `<p class="small soft">Endereço, se quiser informar. Serve para ${esc(c.address_purpose)}.</p>
<div class="two"><div><label for="cep">CEP (opcional)</label><input id="cep" inputmode="numeric" autocomplete="postal-code" maxlength="9"></div><div><label for="numero">Número</label><input id="numero" autocomplete="off" maxlength="20"></div></div>
<div><label for="rua">Rua</label><input id="rua" autocomplete="address-line1" maxlength="120"></div><div><label for="bairro">Bairro</label><input id="bairro" autocomplete="off" maxlength="120"></div>
<div class="two"><div><label for="cidade">Cidade</label><input id="cidade" autocomplete="address-level2" maxlength="120"></div><div><label for="uf">Estado</label><input id="uf" autocomplete="address-level1" maxlength="2"></div></div><p id="cep-aviso" class="small soft" role="status"></p>`;
  const second = s.step === 2;
  const body = `<div class="page step1" id="passo1" data-base="${esc(o.base)}" data-cadastro="${s.registered ? 1 : 0}" data-email="${s.email ? 1 : 0}"${second ? ' hidden' : ''}>${hero(c, o)}
<main class="in"><h1>${esc(c.title)}</h1>${c.subtitle ? `<p class="soft">${esc(c.subtitle)}</p>` : ''}
<p class="bad box" id="erro1" role="alert"${s.error ? '' : ' hidden'}>${esc(s.error)}</p>
${s.sale ? `<a class="button main" href="${o.base}/compra/${esc(s.sale.public_id)}">${s.sale.status === 'paid' ? 'Continuar com o plano' : 'Terminar de pagar o plano'} ${esc(s.sale.plan.name)}</a>` : ''}
${plans.length > 0 ? `<p class="soft">Escolha um plano e pague com Pix.</p>${plans.map((p) => `<button type="button" class="plan" data-plan="${p.id}" data-resumo="${esc(p.name)}" data-preco="${money(p.price_cents)}"><span><b>${together(p.name)}</b><span class="small soft">${together(offered(p))}</span><span class="small soft">${esc(countsShort(p))}</span></span><b>${money(p.price_cents)}</b></button>`).join('')}` : ''}
${typed ? `${code}<button type="button" class="${plans.length > 0 ? '' : 'main'}" id="com-codigo">Entrar com o código</button>` : ''}
${c.free ? `<button type="button" class="${only ? 'main' : ''}" id="gratis">Usar ${duration(c.free_minutes)} grátis</button>` : ''}
${s.registered ? '<button type="button" class="plain" id="outra-pessoa">Outra pessoa vai usar este aparelho</button>' : ''}
<div class="push small soft">${c.footer ? `<p>${esc(c.footer)}</p>` : ''}${help ? `<p>Precisa de ajuda? WhatsApp <a href="${help.url}">${help.number}</a></p>` : ''}<p><a href="${o.base}/privacidade">Privacidade</a> · <a href="${o.base}/termos">Termos de uso</a> · <a href="${o.base}/meus-dados">Meus dados</a></p></div>
<noscript><p class="bad box">Ative o JavaScript do navegador para entrar.</p></noscript></main></div>
<form class="page step2" id="passo2" novalidate${second ? '' : ' hidden'}><header class="top">${brand(c, o)}</header>
<main class="in"><h1>Seus dados</h1><div class="sum"><span><b id="resumo">${only ? 'Acesso grátis' : 'Entrar com o código'}</b></span><b id="resumo-preco"></b></div>
${NAMES}
<div class="two"><div><label for="cpf">CPF</label><input id="cpf" inputmode="numeric" autocomplete="off" maxlength="14" placeholder="000.000.000-00" required><p class="bad" id="cpf-aviso" role="status"></p></div><div><label for="celular">WhatsApp/Celular</label><input id="celular" type="tel" autocomplete="tel-national" maxlength="20" placeholder="(00) 00000-0000" required><p class="bad" id="celular-aviso" role="status"></p></div></div>
${c.pix ? '<div id="email-campo" hidden><label for="email">E-mail</label><input id="email" type="email" autocomplete="email" maxlength="120"><p class="small soft">O Mercado Pago pede um e-mail para gerar o Pix.</p></div>' : ''}
${c.ask_address ? address : ''}
<label class="check"><input type="checkbox" id="adulto"><span>Tenho 18 anos ou mais. Se não tiver, o responsável faz o cadastro com os dados dele.</span></label>
<label class="check"><input type="checkbox" id="aceite"><span>Li o <a href="${o.base}/privacidade" target="_blank" rel="noopener">aviso de privacidade</a> e aceito os <a href="${o.base}/termos" target="_blank" rel="noopener">termos de uso</a>.</span></label>
<p class="bad box" id="erro2" role="alert" hidden></p>
<p class="push small soft">Usamos seus dados para liberar o acesso, e os apagamos ${c.retention_months} ${c.retention_months === 1 ? 'mês' : 'meses'} depois do último uso.</p>
<button type="submit" class="main" id="enviar">Continuar</button><button type="button" class="plain" id="voltar">Voltar</button></main></form>`;
  return frame(c, o, c.brand || 'Wi-Fi', body, true);
}

export type SaleState = 'pending' | 'releasing' | 'ready' | 'over';
export const saleState = (p: Pick<Purchase, 'status' | 'delivered_at' | 'pix_code'>): SaleState =>
  (p.status === 'paid' ? (p.delivered_at ? 'ready' : 'releasing') : p.status === 'pending' && p.pix_code ? 'pending' : 'over');

/** What happens when the minutes to pay are over, said on the page and by WhatsApp. */
export const afterPayTime = (c: Pick<PortalConfig, 'pix_whatsapp'>): string =>
  `Depois disso, a internet é bloqueada de novo. O voucher só é ${c.pix_whatsapp ? 'enviado por WhatsApp' : 'liberado, na página da compra,'} após a confirmação do pagamento.`;

/** One sale: pay it, wait for it, or go in with it. */
export function salePage(c: PortalConfig, o: PageOptions, p: Purchase, qr: string, online: Date | null = null, entered = false): string {
  const state = saleState(p);
  const back = `${o.base}?${new URLSearchParams({ mac: p.mac ?? '', link: p.link })}`;
  const plan = `<div class="sum"><span><b>${esc(p.plan.name)}</b><span class="small soft">${esc(offered(p.plan))}</span><span class="small soft">${esc(howItCounts(p.plan))}</span></span><b>${money(p.amount_cents)}</b></div>`;
  const help = supportWhatsapp(c);
  const seller = `<div class="push small soft"><p>Vendido por ${esc(c.controller)}, ${c.document.length === 11 ? 'CPF' : 'CNPJ'} ${esc(formatDocument(c.document))}. ${esc(c.seller_address)}. Atendimento: ${help ? `WhatsApp <a href="${help.url}">${help.number}</a> ou ` : ''}${esc(c.contact)}.</p><p>Você pode desistir da compra em até 7 dias (Código de Defesa do Consumidor, art. 49). Peça pelo atendimento e informe o número ${esc(p.public_id.slice(0, 8))}.</p><p><a href="${o.base}/termos">Termos de uso</a> · <a href="${o.base}/privacidade">Privacidade</a></p></div>`;
  const bad = '<p class="bad box" id="erro" role="alert" hidden></p>';
  const inside = {
    pending: `<h1>Pague com Pix</h1>${plan}<p class="small soft" id="vence" data-em="${p.expires_at.toISOString()}"></p>
<label for="pix">Pix copia e cola</label><textarea id="pix" rows="3" readonly>${esc(p.pix_code)}</textarea>${bad}
${online ? `<div class="on" id="livre" role="status" data-falta="${Math.max(1, Math.round((online.getTime() - Date.now()) / 1000))}"><b>Internet liberada</b> <span id="livre-ate"></span><br>Abra o app do seu banco, escolha Pix copia e cola e pague. ${afterPayTime(c)}</div>` : ''}
<div id="pedir"${online ? ' hidden' : ''}><div class="on"><b>Acesso temporário de ${c.pix_minutes} minutos</b><br>É o tempo para abrir o app do seu banco e pagar. ${afterPayTime(c)}</div><button type="button" class="main" id="navegar">Copiar o código e liberar a internet</button>
<p class="small soft">${c.pix_charge_whatsapp ? 'Ao tocar, o Pix também vai para o seu WhatsApp. ' : ''}Esta tela pode fechar quando a internet for liberada. No app do banco, escolha Pix copia e cola.</p></div>
<button type="button" id="copiar">Só copiar o código</button>
<details><summary>Pagar com outro celular, pelo QR Code</summary><div class="qr">${qr}</div></details>
${p.charge_message === 'sent' ? '<p class="small soft">Também enviamos o Pix para o WhatsApp do seu cadastro.</p>' : ''}<p id="espera" role="status">Aguardando o pagamento. Esta página avisa sozinha.</p>`,
    releasing: `<h1>Pagamento confirmado</h1>${plan}<p id="espera" role="status">Estamos liberando o seu acesso. Leva alguns segundos.</p>`,
    ready: `<h1>Pagamento confirmado</h1>${plan}<p>Este é o seu código. Guarde: ele serve para entrar de novo${p.plan.max_devices > 1 ? ` e em até ${p.plan.max_devices} aparelhos` : ''}.</p><p class="code">${esc(p.code)}</p>${p.whatsapp === 'sent' ? '<p class="small soft">Também enviamos o código para o WhatsApp do seu cadastro.</p>' : ''}${bad}${entered ? '<div class="on" role="status"><b>Você está na internet.</b> Pode fechar esta página e navegar.</div><button type="button" class="plain" id="entrar">Não abriu? Entrar de novo</button>' : '<button type="button" class="main" id="entrar">Entrar na internet</button>'}`,
    over: `<h1>Este Pix venceu</h1>${plan}<p>Nada foi cobrado. Se você pagou agora há pouco, espere um minuto e abra esta página de novo.</p><a class="button main" href="${esc(back)}">Escolher o plano de novo</a>`,
  }[state];
  return frame(c, o, 'Sua compra', `<div class="page" id="compra" data-base="${esc(`${o.base}/compra/${p.public_id}`)}" data-estado="${state}"><header class="top">${brand(c, o)}</header>
${p.test ? '<p class="test">Venda de teste, sem dinheiro de verdade</p>' : ''}<main class="in">${inside}${seller}</main></div>`, true);
}

const NAMES = `<div class="two"><div><label for="nome">Nome</label><input id="nome" autocomplete="given-name" maxlength="60" required></div><div><label for="sobrenome">Sobrenome</label><input id="sobrenome" autocomplete="family-name" maxlength="100" required></div></div>`;

export function textPage(c: PortalConfig, o: PageOptions, title: string, text: string): string {
  return frame(c, o, title, `<div class="page"><header class="top">${brand(c, o)}</header><main class="in"><div class="text">${esc(text)}</div><p class="push"><a href="${o.base}">Voltar para o acesso</a></p></main></div>`, false);
}

export function requestPage(c: PortalConfig, o: PageOptions): string {
  return frame(c, o, 'Meus dados', `<div class="page"><header class="top">${brand(c, o)}</header>
<form class="in" id="pedido" data-base="${esc(o.base)}" novalidate><h1>Meus dados</h1><p class="soft">Peça para ver, corrigir ou apagar o seu cadastro. A resposta vem em até 15 dias, de graça.</p>
<div><label for="tipo">O que você quer?</label><select id="tipo"><option value="acesso">Ver os meus dados</option><option value="correcao">Corrigir os meus dados</option><option value="exclusao">Apagar os meus dados</option><option value="outro">Outro pedido</option></select></div>
${NAMES}
<div><label for="cpf">CPF usado no cadastro</label><input id="cpf" inputmode="numeric" autocomplete="off" maxlength="14"></div>
<div><label for="contato">WhatsApp/Celular ou e-mail para a resposta</label><input id="contato" autocomplete="off" maxlength="120"></div>
<div><label for="mensagem">Mensagem (opcional)</label><textarea id="mensagem" rows="3" maxlength="1000"></textarea></div>
<p class="small soft">Antes de responder, podemos confirmar que o pedido é seu.</p>
<p class="bad box" id="erro" role="alert" hidden></p><button type="submit" class="main" id="enviar">Enviar pedido</button><p class="push"><a href="${o.base}">Voltar para o acesso</a></p></form>
<main class="in" id="feito" hidden><h1>Pedido recebido</h1><p>Guarde o número do pedido:</p><h1 id="protocolo"></h1><p class="soft">A resposta vem em até 15 dias.</p><p class="push"><a href="${o.base}">Voltar para o acesso</a></p></main></div>`, true);
}

/** In the script's address, so a phone never runs an older copy against a newer page. */
const scriptVersion = (): string => createHash('sha256').update(SCRIPT).digest('hex').slice(0, 10);

/** The page's script, sent as a file: the policy allows no inline one. ES2017, for older phones. */
export const SCRIPT = `(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var value = function (id) { return $(id) ? $(id).value.trim() : ''; };
  var digits = function (s) { return s.replace(/\\D/g, ''); };
  var show = function (box, text) { box.textContent = text; box.hidden = !text; if (text) box.scrollIntoView({ block: 'nearest' }); };
  function send(url, body) {
    return fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) throw new Error(d.error || 'Não foi possível agora. Tente de novo.'); return d; }); },
        function () { throw new Error('Sem resposta do servidor. Confira o Wi-Fi e tente de novo.'); });
  }
  function validCpf(d) {
    if (d.length !== 11 || /^(\\d)\\1+$/.test(d)) return false;
    var dig = function (n) { var s = 0; for (var i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i); return ((s * 10) % 11) % 10; };
    return dig(9) === Number(d[9]) && dig(10) === Number(d[10]);
  }
  var cpf = $('cpf');
  if (cpf) {
    cpf.addEventListener('input', function () {
      var d = digits(cpf.value).slice(0, 11);
      cpf.value = d.replace(/^(\\d{3})(\\d)/, '$1.$2').replace(/^(\\d{3}\\.\\d{3})(\\d)/, '$1.$2').replace(/^(\\d{3}\\.\\d{3}\\.\\d{3})(\\d)/, '$1-$2');
      var bad = d.length === 11 && !validCpf(d);
      cpf.setAttribute('aria-invalid', String(bad));
      if ($('cpf-aviso')) $('cpf-aviso').textContent = bad ? 'Confira os números' : '';
    });
  }

  var phone = $('celular');
  // Autofill and paste may bring the country code or a zero before the area code.
  var mobile = function (s) { var d = digits(s).replace(/^0+/, ''); return (d.length > 11 ? d.replace(/^55/, '') : d).slice(0, 11); };
  var validMobile = function (d) { return /^[1-9][1-9]9\\d{8}$/.test(d); };
  if (phone) {
    phone.addEventListener('input', function () {
      var d = mobile(phone.value);
      phone.value = d.replace(/^(\\d{2})(\\d)/, '($1) $2').replace(/(\\d{5})(\\d)/, '$1-$2');
      var bad = d.length === 11 && !validMobile(d);
      phone.setAttribute('aria-invalid', String(bad));
      $('celular-aviso').textContent = bad ? 'Confira o número' : '';
    });
  }
  /** The first thing wrong with the name, shown in the box. */
  function nameless(box) {
    var id = !value('nome') ? 'nome' : !value('sobrenome') ? 'sobrenome' : '';
    if (id) { show(box, 'Escreva o seu ' + id + '.'); $(id).focus(); }
    return id !== '';
  }

  var request = $('pedido');
  if (request) {
    request.addEventListener('submit', function (e) {
      e.preventDefault();
      if (nameless($('erro'))) return;
      $('enviar').disabled = true;
      send(request.dataset.base + '/meus-dados', { kind: value('tipo'), first_name: value('nome'), last_name: value('sobrenome'), cpf: value('cpf'), contact: value('contato'), message: value('mensagem') })
        .then(function (d) { $('protocolo').textContent = d.protocol; request.hidden = true; $('feito').hidden = false; })
        .catch(function (err) { show($('erro'), err.message); })
        .then(function () { $('enviar').disabled = false; });
    });
    return;
  }

  var sale = $('compra');
  if (sale) {
    var state = sale.dataset.estado;
    var act = function (id, path) {
      if ($(id)) $(id).addEventListener('click', function () {
        var button = this;
        button.disabled = true;
        show($('erro'), '');
        send(sale.dataset.base + path, {}).then(function (d) { location.href = d.go; }).catch(function (err) { show($('erro'), err.message); button.disabled = false; });
      });
    };
    if ($('vence')) $('vence').textContent = 'Este Pix vale até as ' + new Date($('vence').dataset.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    var copy = function () {
      var button = $('copiar'), box = $('pix');
      var done = function () { button.textContent = 'Código copiado'; setTimeout(function () { button.textContent = 'Só copiar o código'; }, 3000); };
      var old = function () { box.focus(); box.select(); try { if (document.execCommand('copy')) done(); } catch (e) { /* it stays selected */ } };
      if (navigator.clipboard) navigator.clipboard.writeText(box.value).then(done, old); else old();
    };
    if ($('copiar')) $('copiar').addEventListener('click', copy);
    // Copied first: some phones close this window as soon as the internet opens.
    if ($('navegar')) $('navegar').addEventListener('click', copy);
    act('navegar', '/navegar');
    act('entrar', '/entrar');
    if ($('livre')) {
      // Seconds left, not an hour: the phone's clock may be wrong.
      var left = Number($('livre').dataset.falta) * 1000;
      $('livre-ate').textContent = 'até ' + new Date(Date.now() + left).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '.';
      setTimeout(function () { $('livre').hidden = true; $('pedir').hidden = false; }, left);
    }
    if (state === 'pending' || state === 'releasing') {
      var ask = function () {
        fetch(sale.dataset.base + '/estado', { credentials: 'same-origin' }).then(function (r) { return r.json(); })
          .then(function (d) { if (d.state && d.state !== state) location.reload(); }).catch(function () { /* next time */ });
      };
      setInterval(ask, 5000);
      document.addEventListener('visibilitychange', function () { if (!document.hidden) ask(); });
    }
    return;
  }

  var one = $('passo1'), two = $('passo2'), plan = null;
  var base = one.dataset.base, registered = one.dataset.cadastro === '1', email = one.dataset.email === '1', kind = 'voucher', query = new URLSearchParams(location.search);
  function enter(extra, box, button) {
    button.disabled = true;
    show(box, '');
    var body = { kind: kind, code: value('codigo'), mac: query.get('mac') || '', link: query.get('link') || '' };
    Object.keys(extra).forEach(function (k) { body[k] = extra[k]; });
    if (kind === 'pix') body.plan = plan;
    send(base + (kind === 'pix' ? '/comprar' : '/entrar'), body).then(function (d) { location.href = d.go || d.page; }).catch(function (err) { show(box, err.message); button.disabled = false; });
  }
  function choose(which, button, words, price) {
    kind = which;
    if (kind === 'voucher' && !value('codigo')) { show($('erro1'), 'Digite o código que você recebeu.'); $('codigo').focus(); return; }
    if (registered && (kind !== 'pix' || email)) { enter({}, $('erro1'), button); return; }
    show($('erro1'), '');
    $('resumo').textContent = words || (kind === 'free' ? 'Acesso grátis' : 'Entrar com o código');
    $('resumo-preco').textContent = price || '';
    if ($('email-campo')) $('email-campo').hidden = kind !== 'pix';
    one.hidden = true; two.hidden = false; window.scrollTo(0, 0); $('nome').focus();
  }
  if ($('com-codigo')) $('com-codigo').addEventListener('click', function () { choose('voucher', this); });
  if ($('codigo')) $('codigo').addEventListener('keydown', function (e) { if (e.key === 'Enter') choose('voucher', $('com-codigo')); });
  if ($('gratis')) $('gratis').addEventListener('click', function () { choose('free', this); });
  Array.prototype.forEach.call(document.querySelectorAll('[data-plan]'), function (b) {
    b.addEventListener('click', function () { plan = Number(b.dataset.plan); choose('pix', b, b.dataset.resumo, b.dataset.preco); });
  });
  if ($('outra-pessoa')) $('outra-pessoa').addEventListener('click', function () { registered = false; this.hidden = true; });
  $('voltar').addEventListener('click', function () { two.hidden = true; one.hidden = false; });
  if ($('cep')) {
    $('cep').addEventListener('input', function () {
      var d = digits(this.value).slice(0, 8);
      this.value = d.replace(/^(\\d{5})(\\d)/, '$1-$2');
      if (d.length !== 8) return;
      var note = $('cep-aviso');
      note.textContent = 'Buscando o endereço...';
      fetch(base + '/cep/' + d, { credentials: 'same-origin' }).then(function (r) { return r.json().then(function (a) {
        if (digits($('cep').value) !== d) return;
        note.textContent = r.ok ? '' : a.error;
        if (r.ok) { $('rua').value = a.street; $('bairro').value = a.district; $('cidade').value = a.city; $('uf').value = a.region; $('numero').focus(); }
      }); }).catch(function () { note.textContent = 'A busca não respondeu. Preencha o endereço.'; });
    });
  }
  two.addEventListener('submit', function (e) {
    e.preventDefault();
    var box = $('erro2');
    if (nameless(box)) return;
    if (!validCpf(digits(value('cpf')))) { show(box, 'CPF inválido. Confira os números.'); cpf.focus(); return; }
    if (!validMobile(mobile(value('celular')))) { show(box, 'WhatsApp/Celular inválido. Use DDD e número, como (65) 99999-1234.'); phone.focus(); return; }
    if (!$('adulto').checked) { show(box, 'O cadastro é feito por quem tem 18 anos ou mais.'); return; }
    if (!$('aceite').checked) { show(box, 'Para continuar, leia o aviso de privacidade e aceite os termos de uso.'); return; }
    enter({ first_name: value('nome'), last_name: value('sobrenome'), cpf: value('cpf'), phone: value('celular'), email: kind === 'pix' ? value('email') : undefined, adult: true, accept: true,
      address: $('cep') ? { postal_code: value('cep'), street: value('rua'), number: value('numero'), district: value('bairro'), city: value('cidade'), region: value('uf') } : null }, box, $('enviar'));
  });
})();
`;
