import type { Language } from './language';

/**
 * The organization that runs this install: who it is, where it is and how to
 * reach it, filled in under Settings → Organization.
 *
 * The form is international. A country is always given, and only Brazil has
 * rules of its own (CNPJ or CPF, CEP, state); elsewhere the tax number, postal
 * code and region are kept as typed. As in the WhatsApp module, what people
 * read here is in Portuguese.
 */
export const ORGANIZATION_KEY = 'organization';

export interface Organization {
  legal_name: string;
  trade_name: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
  /** CNPJ or CPF without punctuation in Brazil; as typed elsewhere. */
  tax_id: string;
  state_registration: string;
  /** Eight digits in Brazil; as typed elsewhere. */
  postal_code: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  /** The two-letter state in Brazil; as typed elsewhere. */
  region: string;
  /** Phones are digits with the country code. */
  phone: string;
  email: string;
  website: string;
  coordinator_name: string;
  coordinator_whatsapp: string;
  support_name: string;
  support_whatsapp: string;
  /** Tell the two of them on WhatsApp when a device goes offline and when it is back. */
  offline_alerts: boolean;
}

/** The alerts the coordinator and the support technician get. */
export const OFFLINE_EVENTS: ReadonlySet<string> = new Set(['device_offline', 'device_online']);

/** The people in the record who get those alerts, each number once. */
export function offlineContacts(org: Partial<Organization> | null, language: Language = 'pt-BR'): { name: string; number: string }[] {
  if (!org?.offline_alerts) return [];
  const en = language === 'en';
  const people = [
    { name: `${org.coordinator_name} (${en ? 'coordinator' : 'coordenador'})`, number: org.coordinator_whatsapp },
    { name: org.support_name ? `${org.support_name} (${en ? 'support' : 'suporte'})` : en ? 'Support technician' : 'Suporte técnico', number: org.support_whatsapp },
  ];
  return people.flatMap(({ name, number }, i) =>
    (number && people.findIndex((p) => p.number === number) === i ? [{ name, number }] : []));
}

export class OrganizationError extends Error {}

const LIMITS = {
  legal_name: [200, 'Razão social'], trade_name: [200, 'Nome fantasia'], tax_id: [40, 'Identificação fiscal'],
  state_registration: [40, 'Inscrição estadual'], postal_code: [20, 'Código postal'], street: [200, 'Endereço'],
  number: [20, 'Número'], complement: [120, 'Complemento'], district: [120, 'Bairro'], city: [120, 'Cidade'],
  region: [120, 'Estado'], phone: [40, 'Telefone'], email: [254, 'E-mail'], website: [300, 'Site'],
  coordinator_name: [80, 'Nome do coordenador'], coordinator_whatsapp: [40, 'WhatsApp do coordenador'],
  support_name: [80, 'Nome do técnico de suporte'], support_whatsapp: [40, 'WhatsApp do técnico de suporte'],
} as const satisfies Record<Exclude<keyof Organization, 'country' | 'offline_alerts'>, readonly [number, string]>;

/** ISO 3166-1 alpha-2, as in frontend/src/utils/organization.ts. */
const COUNTRIES = new Set((
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ '
  + 'DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT '
  + 'JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ '
  + 'OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ '
  + 'UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW').split(' '));

export const BRAZIL_STATES = new Set(
  'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));

/** Enough to catch a slip; only a message sent there proves an address. */
const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>.]+(?:\.[^\s@,;<>.]+)+$/;

const same = (s: string) => new Set(s).size === 1;

/** Modulo 11 check digit over values weighted from the right: 2, 3, … up to `max`, then 2 again. */
function checkDigit(values: number[], max: number): number {
  const sum = values.reduceRight((acc, v, i) => acc + v * (2 + ((values.length - 1 - i) % (max - 1))), 0);
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

function hasCheckDigits(id: string, max: number): boolean {
  // A character counts as its ASCII code less 48, so digits are themselves
  // and a CNPJ with letters (issued since July 2026) follows the same rule.
  const values = [...id].map((c) => c.charCodeAt(0) - 48);
  const base = values.slice(0, -2);
  const first = checkDigit(base, max);
  return first === values.at(-2) && checkDigit([...base, first], max) === values.at(-1);
}

export const isCpf = (id: string): boolean => /^\d{11}$/.test(id) && !same(id) && hasCheckDigits(id, 11);
export const isCnpj = (id: string): boolean => /^[0-9A-Z]{12}\d{2}$/.test(id) && !same(id) && hasCheckDigits(id, 9);

/** Digits with the country code. Without a "+", a number in Brazil has only its area code. */
function phoneNumber(raw: string, country: string, label: string): string {
  if (!raw) return '';
  const digits = raw.replace(/[\s().-]/g, '');
  if (/^\+\d{7,15}$/.test(digits)) return digits.slice(1);
  if (country === 'BR' && /^\d{10,11}$/.test(digits)) return `55${digits}`;
  throw new OrganizationError(country === 'BR'
    ? `${label} inválido. Use DDD e número, como 65 99999-1234.`
    : `${label} inválido. Comece com + e o código do país, como +351 912 345 678.`);
}

function websiteUrl(raw: string): string {
  if (!raw) return '';
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:/i.test(raw) && !/^[^/]+:\d/.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw new OrganizationError('Site inválido. Use o formato www.empresa.com.br.');
  }
  // It is shown as a link, so nothing but a web address gets in.
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || !url.hostname.includes('.')) {
    throw new OrganizationError('Site inválido. Use o formato www.empresa.com.br.');
  }
  return url.pathname === '/' && !url.search && !url.hash ? url.origin : url.href;
}

/** The whole form, checked and in the form it is stored. */
export function parseOrganization(body: unknown): Organization {
  const b = new Map(Object.entries(body && typeof body === 'object' ? body : {}));
  const text = (key: keyof typeof LIMITS): string => {
    // eslint-disable-next-line security/detect-object-injection -- key is one of LIMITS' own
    const [max, label] = LIMITS[key];
    const raw = b.get(key) ?? '';
    if (typeof raw !== 'string') throw new OrganizationError(`${label}: valor inválido.`);
    const t = raw.trim();
    if (t.length > max) throw new OrganizationError(`${label}: no máximo ${max} caracteres.`);
    return t;
  };

  const country = b.get('country');
  if (typeof country !== 'string' || !COUNTRIES.has(country)) throw new OrganizationError('Escolha o país.');
  const brazil = country === 'BR';
  const org: Organization = {
    legal_name: text('legal_name'), trade_name: text('trade_name'), country, tax_id: text('tax_id'),
    state_registration: brazil ? text('state_registration') : '',
    postal_code: text('postal_code'), street: text('street'), number: text('number'), complement: text('complement'),
    district: text('district'), city: text('city'), region: text('region'),
    phone: phoneNumber(text('phone'), country, 'Telefone'), email: text('email'), website: websiteUrl(text('website')),
    coordinator_name: text('coordinator_name'),
    coordinator_whatsapp: phoneNumber(text('coordinator_whatsapp'), country, 'WhatsApp do coordenador'),
    support_name: text('support_name'),
    support_whatsapp: phoneNumber(text('support_whatsapp'), country, 'WhatsApp do técnico de suporte'),
    offline_alerts: b.get('offline_alerts') !== false,
  };
  if (!org.legal_name) throw new OrganizationError('Informe a razão social ou o nome.');
  if (!org.coordinator_name || !org.coordinator_whatsapp) throw new OrganizationError('Informe o nome e o WhatsApp do coordenador do sistema.');
  if (org.email && !EMAIL.test(org.email)) throw new OrganizationError('E-mail inválido. Use o formato nome@empresa.com.br.');
  if (brazil) {
    org.tax_id = org.tax_id.replace(/[\s./-]/g, '').toUpperCase();
    if (org.tax_id && !isCpf(org.tax_id) && !isCnpj(org.tax_id)) throw new OrganizationError('CNPJ ou CPF inválido. Confira os números.');
    org.postal_code = org.postal_code.replace(/[\s.-]/g, '');
    if (org.postal_code && !/^\d{8}$/.test(org.postal_code)) throw new OrganizationError('CEP inválido. Ele tem 8 números.');
    org.region = org.region.toUpperCase();
    if (org.region && !BRAZIL_STATES.has(org.region)) throw new OrganizationError('Escolha o estado.');
  }
  return org;
}
