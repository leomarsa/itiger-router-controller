import express from 'express';
import request from 'supertest';
import { generateCode, maskCodes, maskVouchersForReadOnly } from '../voucherCodes';
import { SECRET_MASK } from '../redactSecrets';

const answer = (role: string) => {
  const app = express();
  app.use((req, _s, next) => { (req as { user?: unknown }).user = { userId: 1, role }; next(); });
  app.use(maskVouchersForReadOnly);
  app.get('/', (_q, s) => { s.json({ rows: [{ message: 'ABCD-2345 (10.0.0.9): logged in', at: new Date(0), n: 3, none: null }] }); });
  return request(app).get('/').then((r) => r.body.rows[0]);
};

describe('voucher codes', () => {
  it('masks every code it makes, inside a log line too', () => {
    for (let i = 0; i < 200; i++) expect(maskCodes(`user ${generateCode()}: logged in`)).toBe(`user ${SECRET_MASK}: logged in`);
  });
  it('leaves other text alone', () => {
    for (const t of ['CCR2004-1G-12S', '2026-12-27', 'AA:BB:CC:DD:EE:FF', '3f2a-aaaa-bbbb-cccc', 'ABCD-23456']) expect(maskCodes(t)).toBe(t);
  });
  it('hides them from read-only accounts only', async () => {
    expect(await answer('viewer')).toEqual({ message: `${SECRET_MASK} (10.0.0.9): logged in`, at: '1970-01-01T00:00:00.000Z', n: 3, none: null });
    expect((await answer('admin')).message).toContain('ABCD-2345');
  });
});
