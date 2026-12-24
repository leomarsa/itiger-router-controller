import * as crypto from 'crypto';
import {
  SERVER_ADDRESS, adoptionScript, freeAddress, isTunnelAddress, lanRules, newKeyPair, parseLanTarget, parsePublicHost, quote, serviceAccess,
} from '../plan';

describe('keys', () => {
  it('makes a matching X25519 pair', () => {
    const { privateKey, publicKey } = newKeyPair();
    expect(Buffer.from(privateKey, 'base64')).toHaveLength(32);
    const key = crypto.createPrivateKey({
      format: 'jwk', key: { kty: 'OKP', crv: 'X25519', d: Buffer.from(privateKey, 'base64').toString('base64url'), x: Buffer.from(publicKey, 'base64').toString('base64url') },
    });
    const x = (crypto.createPublicKey(key).export({ format: 'jwk' }) as { x: string }).x;
    expect(Buffer.from(x, 'base64url').toString('base64')).toBe(publicKey);
  });
});

describe('freeAddress', () => {
  it('skips the manager and addresses in use', () => {
    expect(freeAddress([])).toBe('198.18.0.2');
    expect(freeAddress(['198.18.0.2', '198.18.0.4'])).toBe('198.18.0.3');
  });
  it('knows its own range', () => {
    expect(isTunnelAddress('198.19.255.9')).toBe(true);
    expect(isTunnelAddress('198.20.0.1')).toBe(false);
  });
});

describe('quote', () => {
  it('escapes what RouterOS would expand', () => {
    expect(quote('a"b$c\\d?')).toBe('"a\\"b\\$c\\\\d\\?"');
  });
});

describe('adoptionScript', () => {
  const s = adoptionScript({ privateKey: 'PRIV=', presharedKey: 'PSK=', serverPublicKey: 'PUB=', host: 'vpn.example.com', port: 51820, address: '198.18.0.7', password: 'p$w' });
  it('limits the login and the tunnel to the manager', () => {
    expect(s).toContain(`allowed-address=${SERVER_ADDRESS}/32`);
    expect(s).toContain(`password="p\\$w" address=${SERVER_ADDRESS}/32`);
    expect(s).toContain('/ip address add address=198.18.0.7/32');
  });
  it('has balanced braces, so a pasted block closes', () => {
    expect(s.split('{').length).toBe(s.split('}').length);
  });
});

describe('parsePublicHost', () => {
  it.each([['Painel.Exemplo.com.br', 'painel.exemplo.com.br'], ['203.0.113.7', '203.0.113.7']])('takes %s', (a, b) => expect(parsePublicHost(a)).toBe(b));
  it.each(['https://x.com', 'x.com:51820', 'localhost', 'a b.com', '', null, 'x.com"; /user add'])('refuses %s', (a) => expect(parsePublicHost(a)).toBeNull());
});

describe('parseLanTarget', () => {
  it('takes private addresses', () => {
    expect(parseLanTarget(' 192.168.1.20 ', '80')).toEqual({ host: '192.168.1.20', port: 80 });
    expect(parseLanTarget('100.64.3.4', 8000)).toEqual({ host: '100.64.3.4', port: 8000 });
  });
  it.each([['8.8.8.8', 53], ['127.0.0.1', 80], ['172.32.0.1', 80], ['198.18.0.3', 80], ['camera', 80], ['10.0.0.1', 0], ['10.0.0.1', 70000], ['10.0.0.1', '80;']])(
    'refuses %s:%s', (h, p) => expect(parseLanTarget(h, p)).toBeNull());
});

describe('lanRules', () => {
  it('only lets the manager through', () => {
    const rules = lanRules(5, 20001, { host: '10.0.0.9', port: 80 });
    expect(rules).toHaveLength(3);
    for (const r of rules) expect(r.params).toMatchObject({ 'src-address': SERVER_ADDRESS, comment: 'iTiger acesso 5' });
  });
});

describe('serviceAccess', () => {
  it('ignores the rows of open connections', () => {
    const rows: Record<string, string>[] = [{ name: 'www', dynamic: 'true', port: '1' }, { '.id': '*2', name: 'www', dynamic: 'false', disabled: 'false', port: '8081', 'available-from': '' }];
    expect(serviceAccess(rows, 'www')).toEqual({ ok: true, port: 8081 });
  });
  it('adds the manager to a restricted service, in either spelling', () => {
    expect(serviceAccess([{ '.id': '*8', name: 'winbox', port: '8291', address: '10.0.0.0/8' }], 'winbox')).toEqual({ ok: true, port: 8291, fix: { '.id': '*8', address: '10.0.0.0/8,198.18.0.1/32' } });
    expect(serviceAccess([{ '.id': '*8', name: 'winbox', port: '8291', 'available-from': '10.0.0.0/8' }], 'winbox')).toMatchObject({ fix: { 'available-from': '10.0.0.0/8,198.18.0.1/32' } });
  });
  it('is not fooled by an address that starts the same', () => {
    expect(serviceAccess([{ '.id': '*8', name: 'ssh', port: '22', address: '198.18.0.10/32' }], 'ssh')).toHaveProperty('fix');
  });
  it('leaves a service the owner turned off alone', () => {
    expect(serviceAccess([{ name: 'ssh', disabled: 'true', port: '22' }], 'ssh').ok).toBe(false);
  });
});
