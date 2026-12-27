import { describe, expect, it } from 'vitest';
import { crc16, pixCode } from './pix';

describe('Pix support code', () => {
  it('uses the CRC-16 the Pix manual asks for', () => {
    expect(crc16('123456789')).toBe('29B1');
  });
  it('carries the key, the recipient and no amount', () => {
    expect(pixCode()).toBe(
      '00020126400014br.gov.bcb.pix0118leomarsa@gmail.com5204000053039865802BR5913LEOMAR SOARES6006CUIABA62070503***63041D61',
    );
  });
});
