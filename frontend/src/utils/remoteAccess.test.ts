import { describe, expect, it } from 'vitest';
import { accessTarget, timeLeft } from './remoteAccess';

describe('accessTarget', () => {
  it('links web pages and gives an address for the rest', () => {
    expect(accessTarget({ service: 'webfig', port: 20003 }, 'painel.exemplo.com').href).toBe('https://painel.exemplo.com:20003/');
    expect(accessTarget({ service: 'winbox', port: 20003 }, 'painel.exemplo.com')).toEqual({ text: 'painel.exemplo.com:20003' });
    expect(accessTarget({ service: 'ssh', port: 20003 }, '[2001:db8::1]').text).toBe('ssh -p 20003 usuario@2001:db8::1');
    expect(accessTarget({ service: 'lanweb', port: 20003 }, '2001:db8::1').href).toBe('https://[2001:db8::1]:20003/');
  });
});

describe('timeLeft', () => {
  it('counts down and stops at zero', () => {
    const t = Date.parse('2026-01-01T12:00:00Z');
    expect(timeLeft('2026-01-01T13:30:00Z', t)).toBe('1 h 30 min');
    expect(timeLeft('2026-01-01T11:00:00Z', t)).toBe('0 min');
  });
});
