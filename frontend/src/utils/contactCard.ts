import qrcode from 'qrcode-generator';
import { AUTHOR_URL, DEVELOPER } from '../brand';

const escape = (text: string) => text.replace(/[\\;,]/g, '\\$&');

/**
 * The developer's contact as a vCard 3.0, which phone cameras offer to save. Only what
 * calls for it goes in: less text makes larger squares, easier to read off a screen.
 */
export function developerVCard(): string {
  const names = DEVELOPER.name.split(' ');
  const given = names.shift() ?? '';
  return [
    'BEGIN:VCARD', 'VERSION:3.0',
    `N:${escape(names.join(' '))};${escape(given)};;;`,
    `FN:${escape(DEVELOPER.name)}`,
    `ORG:${escape(DEVELOPER.company)}`,
    `TEL;TYPE=CELL:+${DEVELOPER.whatsapp}`,
    `EMAIL:${DEVELOPER.email}`,
    `URL:${AUTHOR_URL}`,
    'END:VCARD',
  ].join('\r\n');
}

/** A QR code as an SVG that fills its box, with the four-module margin that readers expect. */
export function contactQrSvg(text: string): string {
  const qr = qrcode(0, 'L');
  // The library takes one byte per character, so accents go in as their UTF-8 bytes.
  qr.addData(String.fromCharCode(...new TextEncoder().encode(text)));
  qr.make();
  return qr.createSvgTag({ cellSize: 1, margin: 4, scalable: true });
}
