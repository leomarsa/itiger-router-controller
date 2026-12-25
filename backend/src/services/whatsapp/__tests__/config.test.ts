import { normalizeNumber, parseRecipients, parseServerUrl, parseTemplates, readConfig } from '../config';
import { EVENTS, EVENT_TYPES, localTime, renderAlert, translateMessage } from '../messages';

describe('normalizeNumber', () => {
  it('puts 55 before a Brazilian number typed with only its area code', () => {
    expect(normalizeNumber('(65) 99999-1234')).toBe('5565999991234');
    expect(normalizeNumber('6533221234')).toBe('556533221234');
  });
  it('keeps a number that has its country code, and a group id', () => {
    expect(normalizeNumber('5565999991234')).toBe('5565999991234');
    expect(normalizeNumber('+1 212 555 1234')).toBe('12125551234');
    expect(normalizeNumber('120363025246125486@g.us')).toBe('120363025246125486@g.us');
  });
  it.each(['', '99999-1234', 'joao', '55659999912345678', '65999991234@s.whatsapp.net'])('refuses "%s"', (n) => {
    expect(() => normalizeNumber(n)).toThrow(/inválido/);
  });
});

describe('settings', () => {
  it('takes only an http address without a login or parameters', () => {
    expect(parseServerUrl(' https://evo.example.com/api/ ')).toBe('https://evo.example.com/api');
    for (const bad of ['', 'evo', 'file:///etc/passwd', 'http://a:b@evo.lan', 'http://evo.lan/?x=1']) {
      expect(() => parseServerUrl(bad)).toThrow();
    }
  });
  it('names a recipient by the number when there is no name, and refuses the same number twice', () => {
    expect(parseRecipients([{ number: '65 99999-1234' }])).toEqual([{ name: '5565999991234', number: '5565999991234', enabled: true, site_ids: null }]);
    expect(() => parseRecipients([{ number: '65999991234' }, { number: '+5565999991234' }])).toThrow(/repetido/);
  });
  it('takes an account by its id alone, once, and the sites chosen for a recipient', () => {
    expect(parseRecipients([{ user_id: 3, name: 'x', number: 'x', site_ids: [2, 2, 5] }])).toEqual([{ user_id: 3, name: '', number: '', enabled: true, site_ids: [2, 5] }]);
    expect(() => parseRecipients([{ user_id: 3 }, { user_id: 3 }])).toThrow(/repetido/);
    expect(() => parseRecipients([{ user_id: '3 OR 1=1' }])).toThrow(/usuário/);
    for (const site_ids of ['1', [0], ['1'], [1.5]]) expect(() => parseRecipients([{ number: '65999991234', site_ids }])).toThrow(/sites/);
  });
  it('never turns an empty list of sites into every site', () => {
    expect(parseRecipients([{ number: '65999991234', site_ids: [] }])[0].site_ids).toEqual([]);
    expect(readConfig({ recipients: [{ name: 'A', number: '1', enabled: true }] }).recipients[0].site_ids).toBeNull();
  });
  it('drops empty and unknown texts', () => {
    expect(parseTemplates({ default: 'a', device_offline: ' ', nope: 'x' }, EVENT_TYPES)).toEqual({ default: 'a' });
  });
});

describe('renderAlert', () => {
  const alert = { eventType: 'device_offline', message: 'RB is offline: timeout', deviceName: 'RB', at: new Date('2026-12-24T20:00:00Z'), timeZone: 'America/Cuiaba' };

  it('writes the standard text in Portuguese, at local time, without the empty lines', () => {
    expect(renderAlert({}, alert)).toBe(
      '🔴 *Equipamento fora do ar*\nEquipamento: RB\nRB está fora do ar. Motivo: timeout\nHorário: 24/12/2026, 16:00\n_iTiger Router Controller_');
    expect(renderAlert({}, { ...alert, deviceName: undefined })).not.toContain('Equipamento:');
  });
  it('writes the standard text in English for a company in English, and keeps an edited one', () => {
    expect(renderAlert({}, alert, 'en')).toBe(
      '🔴 *Device offline*\nDevice: RB\nRB is offline: timeout\nTime: 24/12/2026, 16:00\n_iTiger Router Controller_');
    expect(renderAlert({ default: 'Aviso: {alerta}' }, alert, 'en')).toBe('Aviso: Device offline');
  });
  it('prefers the text of the alert type, then the standard one', () => {
    expect(renderAlert({ default: 'D', device_offline: 'O {equipamento} {outra}' }, alert)).toBe('O RB {outra}');
    expect(renderAlert({ default: 'D' }, alert)).toBe('D');
  });
  it('does not let a device name format the message, or fill in variables', () => {
    expect(renderAlert({ default: '{equipamento}' }, { ...alert, deviceName: '*RB* {mensagem}' })).toBe('*\u200bRB*\u200b {mensagem}');
  });
  it('cuts long details', () => {
    expect(renderAlert({}, { ...alert, details: 'a'.repeat(9000) }).length).toBeLessThan(1800);
  });
  it('leaves a message it does not know as written', () => {
    expect(translateMessage('ether1 on RB is receiving 12 bad frames')).toBe('ether1 on RB is receiving 12 bad frames');
  });
  it('falls back to UTC for a zone it cannot use', () => {
    expect(localTime(alert.at, 'Nowhere/X')).toBe('24/12/2026, 20:00 UTC');
  });
  it('lists each type once', () => {
    expect(EVENT_TYPES.size).toBe(EVENTS.length);
  });
});

describe('PPP client messages', () => {
  it('go out in Portuguese', () => {
    expect(translateMessage('6 of 10 PPP clients on core disconnected within 10 minutes (60%). 4 still connected.'))
      .toBe('6 de 10 clientes de core caíram em até 10 minutos (60%). Continuam conectados: 4.');
    expect(translateMessage('PPP client joao (João) on core has been disconnected for 5 min.')).toBe('Cliente joao (João) em core está desconectado há 5 min.');
    expect(translateMessage('PPP client joao on core is connected again.')).toBe('Cliente joao em core voltou a conectar.');
  });
});

describe('radio link messages', () => {
  it('go out in Portuguese', () => {
    expect(translateMessage('Wireless link Torre ↔ Fazenda has been down for 5 min.')).toBe('Enlace Torre ↔ Fazenda fora do ar há 5 min.');
    expect(translateMessage('Wireless link Torre ↔ Fazenda is up again.')).toBe('Enlace Torre ↔ Fazenda voltou.');
    expect(translateMessage('Wireless link Torre ↔ Fazenda: signal at Fazenda is -72 dBm, 10 dB below its usual -62 dBm.'))
      .toBe('Enlace Torre ↔ Fazenda: sinal em Fazenda está em -72 dBm, 10 dB abaixo do normal (-62 dBm).');
    expect(translateMessage('Wireless link Torre ↔ Fazenda: Torre is transmitting at 65 Mbps, 52% below its usual 135 Mbps.'))
      .toBe('Enlace Torre ↔ Fazenda: Torre transmite a 65 Mbps, 52% abaixo do normal (135 Mbps).');
  });
});
