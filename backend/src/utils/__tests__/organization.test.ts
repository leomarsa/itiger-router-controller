import { isCnpj, isCpf, offlineContacts, OrganizationError, parseOrganization } from '../organization';

const ana = { coordinator_name: 'Ana', coordinator_whatsapp: '+5565999991234' };
const br = { country: 'BR', legal_name: 'Empresa Exemplo Ltda', ...ana };
const pt = { country: 'PT', legal_name: 'Exemplo, Lda', ...ana };

describe('Brazilian tax numbers', () => {
  it('accepts valid ones, letters included', () => {
    expect(isCnpj('11222333000181')).toBe(true);
    // The Receita Federal's own example of a CNPJ with letters.
    expect(isCnpj('12ABC34501DE35')).toBe(true);
    expect(isCpf('52998224725')).toBe(true);
  });
  it('refuses wrong check digits, repeated digits and other lengths', () => {
    for (const id of ['11222333000182', '12ABC34501DE36', '00000000000000', '1122233300018', '']) expect(isCnpj(id)).toBe(false);
    for (const id of ['52998224724', '11111111111', '5299822472']) expect(isCpf(id)).toBe(false);
  });
});

describe('parseOrganization', () => {
  it('stores Brazilian numbers without punctuation', () => {
    expect(parseOrganization({
      ...br, tax_id: '12.abc.345/01de-35', postal_code: '01001-000', region: 'sp', phone: '(65) 3333-1234', coordinator_whatsapp: '65 99999-1234',
      email: 'a@empresa.com.br', website: 'www.empresa.com.br',
    })).toMatchObject({
      tax_id: '12ABC34501DE35', postal_code: '01001000', region: 'SP', phone: '556533331234', coordinator_whatsapp: '5565999991234',
      website: 'https://www.empresa.com.br', trade_name: '', street: '', offline_alerts: true,
    });
  });
  it('keeps other countries’ numbers as typed, and drops the Brazilian-only field', () => {
    expect(parseOrganization({
      ...pt, tax_id: '500 000 000', postal_code: '1000-001', region: 'Lisboa',
      phone: '+351 212 345 678', state_registration: 'x',
    })).toMatchObject({ tax_id: '500 000 000', postal_code: '1000-001', region: 'Lisboa', phone: '351212345678', state_registration: '' });
  });
  it.each([
    ['no country', { ...br, country: undefined }],
    ['an unknown country', { ...br, country: 'XX' }],
    ['no name', { ...br, legal_name: '  ' }],
    ['a wrong CNPJ', { ...br, tax_id: '11.222.333/0001-82' }],
    ['a short CEP', { ...br, postal_code: '0100' }],
    ['an unknown state', { ...br, region: 'XX' }],
    ['a foreign number without its country code', { ...pt, phone: '212345678' }],
    ['no coordinator', { ...br, coordinator_name: '' }],
    ['a coordinator without WhatsApp', { ...br, coordinator_whatsapp: '' }],
    ['a bad e-mail', { ...br, email: 'a@b' }],
    ['a link that runs code', { ...br, website: 'javascript:alert(1)' }],
    ['a value that is not text', { ...br, city: { a: 1 } }],
    ['too long a value', { ...br, city: 'x'.repeat(121) }],
  ])('refuses %s', (_name, body) => {
    expect(() => parseOrganization(body)).toThrow(OrganizationError);
  });
  it('refuses a body that is not an object', () => {
    for (const b of [null, undefined, 'x', []]) expect(() => parseOrganization(b)).toThrow(OrganizationError);
  });
  it('takes a site with a port or a path', () => {
    const site = (website: string) => parseOrganization({ ...br, website }).website;
    expect(site('empresa.com.br:8443/loja')).toBe('https://empresa.com.br:8443/loja');
    expect(site('http://empresa.com.br/')).toBe('http://empresa.com.br');
  });
});

describe('offlineContacts', () => {
  const org = parseOrganization({ ...br, support_name: 'Beto', support_whatsapp: '65 98888-4321' });
  it('names the coordinator and the support technician', () => {
    expect(offlineContacts(org)).toEqual([
      { name: 'Ana (coordenador)', number: '5565999991234' }, { name: 'Beto (suporte)', number: '5565988884321' },
    ]);
  });
  it('writes once to someone who is both, and to nobody when turned off', () => {
    expect(offlineContacts({ ...org, support_whatsapp: org.coordinator_whatsapp })).toHaveLength(1);
    expect(offlineContacts({ ...org, support_whatsapp: '' })).toHaveLength(1);
    expect(offlineContacts({ ...org, offline_alerts: false })).toEqual([]);
    expect(offlineContacts(null)).toEqual([]);
  });
});
