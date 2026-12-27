import { parseBaseUrl, parsePhone, parseSender } from '../config';
import { deliveryReport, readStatus, sendSms } from '../infobipClient';
import { codeText } from '../../phoneCodes';
import { FakeInfobip } from './fakeInfobip';

describe('SMS settings', () => {
  it('takes only an address of Infobip, over HTTPS', () => {
    expect(parseBaseUrl(' abc123.api.infobip.com/ ')).toBe('https://abc123.api.infobip.com');
    expect(parseBaseUrl('https://abc123.api.infobip.com/sms')).toBe('https://abc123.api.infobip.com');
    for (const bad of ['', 'http://abc.api.infobip.com', 'https://infobip.com.evil.com', 'https://evilinfobip.com', 'https://a@abc.api.infobip.com', 'https://abc.api.infobip.com:8443', 'https://169.254.169.254']) {
      expect(() => parseBaseUrl(bad)).toThrow();
    }
  });
  it('reads phones as people write them', () => {
    expect(parsePhone('(65) 99999-1234')).toBe('5565999991234');
    expect(parsePhone('+1 202 555 0123')).toBe('12025550123');
    for (const bad of ['', '999', 'abc', null]) expect(() => parsePhone(bad)).toThrow();
  });
  it('checks the sender', () => {
    expect([parseSender('ServiceSMS'), parseSender('28149')]).toEqual(['ServiceSMS', '28149']);
    for (const bad of ['', 'nome comprido demais', 'ação', '1']) expect(() => parseSender(bad)).toThrow();
  });
});

describe('Infobip', () => {
  const fake = new FakeInfobip();
  let account: { base_url: string; api_key: string; sender: string };
  beforeAll(async () => { account = { base_url: await fake.listen(), api_key: 'key-1', sender: 'ServiceSMS' }; });
  afterAll(() => fake.close());

  it('sends in the documented form and keeps the id', async () => {
    expect(await sendSms(account, '5565999991234', 'oi')).toEqual({ id: 'm-1', status: { state: 'sent', error: null } });
    expect(fake.sent).toEqual([{ sender: 'ServiceSMS', to: '5565999991234', text: 'oi' }]);
  });
  it('says what is wrong without repeating the server', async () => {
    await expect(sendSms({ ...account, api_key: 'x' }, '5565999991234', 'oi')).rejects.toThrow('A Infobip recusou a chave (API key).');
    fake.http = 403;
    await expect(sendSms(account, '5565999991234', 'oi')).rejects.toThrow(/sms:message:send/);
    fake.http = 500;
    await expect(sendSms(account, '5565999991234', 'oi')).rejects.toThrow('A Infobip respondeu com erro HTTP 500.');
    fake.http = 200;
  });
  it('reads the delivery report of its own message', async () => {
    fake.reports = [{ messageId: 'm-1', status: { groupId: 3, name: 'DELIVERED_TO_HANDSET' } }];
    expect(await deliveryReport(account, 'm-1')).toEqual({ state: 'delivered', error: null });
    expect(await deliveryReport(account, 'm-2')).toBeNull();
  });
  it('tells accepted, delivered and refused apart', () => {
    expect(readStatus({ groupId: 3, name: 'DELIVERED_TO_OPERATOR' }).state).toBe('sent');
    expect(readStatus({ groupId: 5, name: 'REJECTED_NOT_ENOUGH_CREDITS' })).toEqual({ state: 'failed', error: 'A conta Infobip está sem créditos.' });
    expect(readStatus({ groupId: 5, name: '<b>x</b>' }).error).toBe('A Infobip recusou o SMS (desconhecido).');
    expect(readStatus(undefined).state).toBe('failed');
  });
});

it('fits a code in one SMS of plain characters', () => {
  for (const purpose of ['verify', 'recover', 'login'] as const) {
    for (const language of ['pt-BR', 'en'] as const) {
      const text = codeText(purpose, '123456', language);
      expect(text.length).toBeLessThanOrEqual(160);
      expect(text).toMatch(/^[\x20-\x7e]+$/);
      expect(text).toContain('123456');
    }
  }
});
