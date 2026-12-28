import { isIPv4 } from 'net';
import { isCnpj, isCpf } from '../../utils/organization';
import { DEFAULT_PRIVACY, DEFAULT_TERMS } from './texts';

/** What the guests' page of one router looks like and asks. */
export const TEMPLATES = ['pousada', 'comercio', 'evento', 'minimalista'] as const;
export type Template = (typeof TEMPLATES)[number];

export interface PortalConfig {
  template: Template;
  /** Shown beside the logo. */
  brand: string;
  title: string;
  subtitle: string;
  /** Large words over the picture (comércio, evento). */
  highlight: string;
  footer: string;
  /** Button color, or '' for the template's own. */
  color: string;
  voucher: boolean;
  free: boolean;
  free_minutes: number;
  /** One free access per CPF in this many hours. */
  free_every_hours: number;
  /** Sell the plans by Pix, to this account (payment_gateways). */
  pix: boolean;
  gateway_id: number | null;
  /** Minutes online to open the bank's app and pay. */
  pix_minutes: number;
  /** How many times a day a person, or a phone, can have those minutes; 0 for no limit. */
  pix_times: number;
  /** Send the Pix to pay by WhatsApp too, when the guest asks for the minutes to pay. */
  pix_charge_whatsapp: boolean;
  /** Send the code that was bought by WhatsApp, to the phone of the registration. */
  pix_whatsapp: boolean;
  /** And one warning there, about 15 minutes before what was bought ends. */
  pix_warn: boolean;
  /** The seller's address, which a sale online must show (Decreto 7.962/2013, art. 2). */
  seller_address: string;
  ask_address: boolean;
  address_purpose: string;
  /** Who decides about the data (LGPD, art. 5, VI). */
  controller: string;
  document: string;
  contact: string;
  /** Where guests ask for help: a WhatsApp number, digits only with the area code; '' to show `contact`. */
  support_whatsapp: string;
  /** Months a registration and its connections are kept after the last access. */
  retention_months: number;
  /** Keep how much data each connection used. The privacy notice says so while it is on. */
  keep_usage: boolean;
  privacy: string;
  terms: string;
}

export const DEFAULT_CONFIG: PortalConfig = {
  template: 'pousada', brand: 'iTiger', title: 'Bem-vindo ao nosso Wi-Fi', subtitle: 'Faça um cadastro rápido para usar a internet.',
  highlight: '', footer: '', color: '',
  voucher: true, free: false, free_minutes: 30, free_every_hours: 24,
  pix: false, gateway_id: null, pix_minutes: 3, pix_times: 0, pix_charge_whatsapp: true, pix_whatsapp: true, pix_warn: true, seller_address: '',
  ask_address: false, address_purpose: 'emitir nota ou recibo',
  controller: '', document: '', contact: '', support_whatsapp: '', retention_months: 12, keep_usage: true,
  privacy: DEFAULT_PRIVACY, terms: DEFAULT_TERMS,
};

export class PortalError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

const TEXT_LIMITS = {
  brand: [40, 'Nome ao lado do logo'], title: [80, 'Título'], subtitle: [160, 'Frase'], highlight: [60, 'Destaque'], footer: [160, 'Rodapé'],
  address_purpose: [120, 'Para que serve o endereço'], seller_address: [250, 'Endereço de quem vende'], controller: [200, 'Responsável pelos dados'], document: [20, 'CNPJ ou CPF'],
  contact: [200, 'Contato para privacidade'], privacy: [30_000, 'Aviso de privacidade'], terms: [30_000, 'Termos de uso'],
} as const;

function whole(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new PortalError(`${label}: use um número inteiro de ${min} a ${max}.`);
  }
  return value;
}

/** The whole form, checked. A field left out keeps its default. */
export function parseConfig(body: unknown): PortalConfig {
  const b = new Map(Object.entries({ ...DEFAULT_CONFIG, ...(body && typeof body === 'object' ? body : {}) }));
  const text = (key: keyof typeof TEXT_LIMITS): string => {
    // eslint-disable-next-line security/detect-object-injection -- key is one of TEXT_LIMITS' own
    const [max, label] = TEXT_LIMITS[key];
    const raw = b.get(key);
    if (typeof raw !== 'string') throw new PortalError(`${label}: valor inválido.`);
    if (raw.length > max) throw new PortalError(`${label}: no máximo ${max} caracteres.`);
    return raw.replace(/\r\n/g, '\n').trim();
  };
  const template = TEMPLATES.find((t) => t === b.get('template'));
  if (!template) throw new PortalError('Escolha um dos modelos.');
  const color = b.get('color');
  if (typeof color !== 'string' || !/^(#[0-9a-f]{6})?$/i.test(color)) throw new PortalError('Cor inválida.');
  const config: PortalConfig = {
    template, color: color.toLowerCase(),
    brand: text('brand'), title: text('title'), subtitle: text('subtitle'), highlight: text('highlight'), footer: text('footer'),
    voucher: b.get('voucher') === true, free: b.get('free') === true,
    free_minutes: whole(b.get('free_minutes'), 5, 10_080, 'Minutos grátis'),
    free_every_hours: whole(b.get('free_every_hours'), 1, 8_760, 'Intervalo do acesso grátis'),
    pix: b.get('pix') === true, gateway_id: b.get('gateway_id') === null ? null : whole(b.get('gateway_id'), 1, 2 ** 31 - 1, 'Conta que recebe'),
    pix_minutes: whole(b.get('pix_minutes'), 3, 30, 'Minutos para pagar'), pix_times: whole(b.get('pix_times'), 0, 50, 'Vezes por dia'), pix_charge_whatsapp: b.get('pix_charge_whatsapp') === true, pix_whatsapp: b.get('pix_whatsapp') === true, pix_warn: b.get('pix_warn') === true, seller_address: text('seller_address'),
    ask_address: b.get('ask_address') === true, address_purpose: text('address_purpose'),
    controller: text('controller'), document: text('document').replace(/[\s./-]/g, '').toUpperCase(), contact: text('contact'),
    support_whatsapp: (typeof b.get('support_whatsapp') === 'string' ? String(b.get('support_whatsapp')) : '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''),
    retention_months: whole(b.get('retention_months'), 1, 60, 'Prazo de guarda'),
    keep_usage: b.get('keep_usage') === true,
    privacy: text('privacy'), terms: text('terms'),
  };
  // Eight digits too: landlines, and accounts older than the ninth digit, have WhatsApp.
  if (config.support_whatsapp && !/^[1-9]{2}\d{8,9}$/.test(config.support_whatsapp)) throw new PortalError('WhatsApp de atendimento inválido. Use DDD e número, como 65 99999-1234.');
  if (config.document && !isCpf(config.document) && !isCnpj(config.document)) throw new PortalError('CNPJ ou CPF inválido. Confira os números.');
  return config;
}

/** What is still missing before the page may collect anyone's data. */
export function missingToOpen(c: PortalConfig): string | null {
  if (!c.voucher && !c.free && !c.pix) return 'Escolha pelo menos uma forma de acesso: voucher, grátis ou Pix.';
  if (!c.title) return 'Escreva o título da página.';
  if (!c.controller || !c.document) return 'Informe quem é o responsável pelos dados e o CNPJ ou CPF.';
  if (c.pix && !c.gateway_id) return 'Escolha a conta que recebe o Pix.';
  if (c.pix && c.seller_address.length < 10) return 'Informe o endereço de quem vende. A lei exige mostrá-lo ao comprador.';
  if (!c.contact) return 'Informe um contato para assuntos de privacidade.';
  if (c.ask_address && !c.address_purpose) return 'Diga para que serve o endereço.';
  if (c.privacy.length < 200 || c.terms.length < 200) return 'Preencha o aviso de privacidade e os termos de uso.';
  return null;
}

/** The support number to read and to tap; null when there is none. */
export function supportWhatsapp(c: Pick<PortalConfig, 'support_whatsapp'>): { number: string; url: string } | null {
  const n = c.support_whatsapp;
  return n ? { number: `(${n.slice(0, 2)}) ${n.slice(2, -4)}-${n.slice(-4)}`, url: `https://wa.me/55${n}` } : null;
}

/** 12345678000199 as 12.345.678/0001-99, and a CPF the usual way. */
export function formatDocument(d: string): string {
  return d.length === 11 ? d.replace(/^(...)(...)(...)(..)$/, '$1.$2.$3-$4') : d.replace(/^(..)(...)(...)(....)(..)$/, '$1.$2.$3/$4-$5');
}

const IMAGES: [string, (b: Buffer) => boolean][] = [
  ['image/png', (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
  ['image/jpeg', (b) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))],
  ['image/webp', (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'],
];
const MAX_LOGO = 300 * 1024;

/** A logo as a data: URL, or null for iTiger's. Never SVG, which can carry script. */
export function parseLogo(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const m = typeof raw === 'string' && raw.length < MAX_LOGO * 1.4 + 64 ? /^data:image\/[a-z+]+;base64,([A-Za-z0-9+/]+=*)$/.exec(raw) : null;
  if (!m) throw new PortalError('Logo: envie uma imagem PNG, JPG ou WebP de até 300 KB.');
  const bytes = Buffer.from(m[1], 'base64');
  const type = IMAGES.find(([, is]) => is(bytes))?.[0];
  if (!type || bytes.length > MAX_LOGO) throw new PortalError('Logo: envie uma imagem PNG, JPG ou WebP de até 300 KB.');
  return `data:${type};base64,${bytes.toString('base64')}`;
}

/** The public name of the guests' page, with a port only when it isn't 443. */
export function parseHost(raw: unknown): string {
  const host = typeof raw === 'string' ? raw.trim().toLowerCase().replace(/^https:\/\//, '').replace(/\/$/, '') : '';
  if (host === '') return '';
  const m = /^([a-z0-9.-]{4,253})(?::(\d{1,5}))?$/.exec(host);
  const labels = m ? m[1].split('.') : [];
  if (!m || labels.length < 2 || isIPv4(m[1]) || !labels.every((l) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(l))
    || (m[2] && !(Number(m[2]) > 0 && Number(m[2]) < 65_536))) {
    throw new PortalError('Informe só o domínio, como wifi.empresa.com.br.');
  }
  return m[2] && m[2] !== '443' ? host : m[1];
}
