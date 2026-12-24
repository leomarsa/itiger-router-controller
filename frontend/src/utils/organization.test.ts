import { describe, expect, it } from 'vitest';
import { completeCep, countries, countryLabels, EMPTY_ORGANIZATION, organizationForm, withCepAddress } from './organization';

const base = { ...EMPTY_ORGANIZATION, legal_name: 'Empresa' };

describe('organization form', () => {
  it('names every country in Portuguese', () => {
    const list = countries();
    expect(list.find((c) => c.code === 'BR')?.name).toBe('Brasil');
    expect(list.every((c) => c.name !== c.code)).toBe(true);
    expect(new Set(list.map((c) => c.code)).size).toBe(249);
  });
  it('uses each country’s own names', () => {
    expect(countryLabels('BR')).toMatchObject({ taxId: 'CNPJ ou CPF', postalCode: 'CEP' });
    expect(countryLabels('PT').taxId).toBe('NIF');
    expect(countryLabels('JP').postalCode).toBe('Código postal');
  });
  it('writes saved Brazilian numbers as people do, and leaves others alone', () => {
    const saved = { ...base, tax_id: '12ABC34501DE35', postal_code: '01001000', phone: '556533331234', coordinator_whatsapp: '5565999991234' };
    expect(organizationForm(saved)).toMatchObject({
      tax_id: '12.ABC.345/01DE-35', postal_code: '01001-000', phone: '+55 (65) 3333-1234', coordinator_whatsapp: '+55 (65) 99999-1234',
    });
    expect(organizationForm({ ...saved, country: 'US' })).toMatchObject({ tax_id: '12ABC34501DE35', postal_code: '01001000' });
    expect(organizationForm(null).country).toBe('BR');
  });
  it('looks a CEP up only when it is complete', () => {
    expect(completeCep('01001-000')).toBe('01001000');
    for (const t of ['', '01001-00', '01001-0000', 'abcdefgh']) expect(completeCep(t)).toBeNull();
  });
  it('fills the address in, and keeps a typed street the CEP does not have', () => {
    const full = { street: 'Praça da Sé', district: 'Sé', city: 'São Paulo', region: 'SP' };
    const town = { street: '', district: '', city: 'Vila', region: 'MT' };
    const first = withCepAddress(base, full, null);
    expect(first).toMatchObject(full);
    expect(withCepAddress(first, town, full)).toMatchObject(town);
    expect(withCepAddress({ ...first, street: 'Rua A' }, town, full)).toMatchObject({ street: 'Rua A', district: '', city: 'Vila' });
  });
});
