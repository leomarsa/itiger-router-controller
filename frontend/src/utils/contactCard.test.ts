import { describe, expect, it } from 'vitest';
import { contactQrSvg, developerVCard } from './contactCard';

describe('developer contact card', () => {
  it('is a vCard with the full name and the contacts on the page', () => {
    const lines = developerVCard().split('\r\n');
    expect(lines[0]).toBe('BEGIN:VCARD');
    expect(lines[lines.length - 1]).toBe('END:VCARD');
    expect(lines).toEqual(expect.arrayContaining([
      'N:Soares de Almeida;Leomar;;;', 'FN:Leomar Soares de Almeida', 'TEL;TYPE=CELL:+5565996760062', 'URL:https://github.com/leomarsa',
    ]));
  });
  it('fits in a QR code', () => {
    expect(contactQrSvg(developerVCard())).toMatch(/^<svg/);
  });
});
