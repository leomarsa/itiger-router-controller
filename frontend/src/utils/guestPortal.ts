import { money } from './plans';
import { dataLabel } from './vouchers';
import type { GuestAddress, GuestRecord, PortalTemplate } from '../services/api';

export const TEMPLATES: { id: PortalTemplate; name: string; hint: string; colors: [string, string, string] }[] = [
  { id: 'pousada', name: 'Pousada', hint: 'Claro, com paisagem', colors: ['#cfe3ea', '#ffffff', '#2f6657'] },
  { id: 'comercio', name: 'Comércio', hint: 'Claro, com oferta em destaque', colors: ['#c8321c', '#ffffff', '#1b1b1b'] },
  { id: 'evento', name: 'Evento', hint: 'Escuro, com palco e luzes', colors: ['#3a122f', '#170c14', '#ffb11b'] },
  { id: 'minimalista', name: 'Minimalista', hint: 'Escuro e discreto', colors: ['#0f1417', '#0f1417', '#7cc4ff'] },
];

export const formatCpf = (d: string): string => d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
export const formatMobile = (d: string): string => d.replace(/^(\d{2})(\d{5})(\d{4})$/, '($1) $2-$3');

/** The same two, while someone types. A pasted number may bring the country code or a zero before the area code. */
export const typeCpf = (text: string): string => text.replace(/\D/g, '').slice(0, 11)
  .replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3}\.\d{3})(\d)/, '$1.$2').replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, '$1-$2');
export function typeMobile(text: string): string {
  const d = text.replace(/\D/g, '').replace(/^0+/, '');
  return (d.length > 11 ? d.replace(/^55/, '') : d).slice(0, 11).replace(/^(\d{2})(\d)/, '($1) $2').replace(/(\d{5})(\d)/, '$1-$2');
}

/** Registrations keep the whole name; the first word is the first name. */
export function splitName(name: string): { first_name: string; last_name: string } {
  const [first = '', ...rest] = name.trim().split(/\s+/);
  return { first_name: first, last_name: rest.join(' ') };
}

export const addressLine = (a: GuestAddress | null): string => (!a ? ''
  : [[a.street, a.number].filter(Boolean).join(', '), a.district, [a.city, a.region].filter(Boolean).join('/'), a.postal_code.replace(/^(\d{5})(\d{3})$/, '$1-$2')]
    .filter(Boolean).join(' · '));

/** Whole days until a date, 0 today and negative once it has passed. */
export function daysLeft(due: string, now = new Date()): number {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((day(new Date(due)) - day(now)) / 86_400_000);
}

/** What is handed to a guest who asks for their own data, as plain text; for them, always in Portuguese. */
export function recordText(r: GuestRecord, when: (iso: string) => string): string {
  return [
    'DADOS DO CADASTRO DE WI-FI', '',
    `Nome: ${r.data.name}`, `CPF: ${formatCpf(r.data.cpf)}`, `WhatsApp/Celular: ${formatMobile(r.data.phone)}`,
    ...(r.data.email ? [`E-mail: ${r.data.email}`] : []),
    ...(r.data.address ? [`Endereço: ${addressLine(r.data.address)}`] : []),
    `Aceite dos termos: ${when(r.accepted_at)}${r.accepted_ip ? `, IP ${r.accepted_ip}` : ''}`,
    '', 'ACESSOS', ...r.accesses.map((a) => `${when(a.created_at)} | ${a.username} | ${a.mac ?? ''}`),
    ...(r.purchases.length ? ['', 'COMPRAS', ...r.purchases.map((p) => `${when(p.paid_at ?? p.created_at)} | ${p.plan} | ${money(p.amount_cents)} | ${p.paid_at ? `pago` : `não pago`} | ${p.number}`)] : []),
    '', `CONEXÕES (início | fim | IP | aparelho | baixou | enviou)`,
    ...r.connections.map((c) => `${when(c.started_at)} | ${when(c.ended_at ?? c.last_seen_at)} | ${c.ip ?? ''} | ${c.mac ?? ''} | ${c.downloaded === null ? '' : dataLabel(c.downloaded)} | ${c.uploaded === null ? '' : dataLabel(c.uploaded)}`), '',
  ].join('\r\n');
}

const LOGO_BYTES = 300 * 1024;

/** An image file as a data: URL small enough for a phone on slow Wi-Fi: at most 600 × 240. */
export async function readLogo(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 600 / image.naturalWidth, 240 / image.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = canvas.toDataURL('image/png');
    return png.length * 0.75 < LOGO_BYTES ? png : canvas.toDataURL('image/webp', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}
