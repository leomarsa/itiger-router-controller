import { filledDetails, parseSiteDetails, siteDetailSets } from '../siteDetails';

describe('parseSiteDetails', () => {
  it('needs nothing, and leaves out what was not sent', () => {
    expect(parseSiteDetails({})).toEqual({});
    expect(parseSiteDetails(undefined)).toEqual({});
    expect(parseSiteDetails({ contact_name: '  ' })).toEqual({ contact_name: null });
  });
  it('cleans up what was typed', () => {
    expect(parseSiteDetails({
      location_address: ' Rua A, 10 ', location_lat: '-15.6010', location_lng: -56.0974,
      contact_name: 'Maria', contact_whatsapp: '(65) 99999-1234', contact_email: ' maria@empresa.com.br ',
    })).toEqual({
      location_address: 'Rua A, 10', location_lat: -15.601, location_lng: -56.0974,
      contact_name: 'Maria', contact_whatsapp: '5565999991234', contact_email: 'maria@empresa.com.br',
    });
  });
  it.each([
    [{ location_lat: 91, location_lng: 0 }, /Coordenadas/],
    [{ location_lat: 0, location_lng: [1] }, /Coordenadas/],
    [{ location_lat: -15.6 }, /juntas/],
    [{ contact_whatsapp: '9999' }, /WhatsApp/],
    [{ contact_whatsapp: '120363025246125486@g.us' }, /grupo/],
    [{ contact_email: 'maria@empresa' }, /E-mail/],
    [{ contact_email: 'a@b.com, c@d.com' }, /E-mail/],
    [{ contact_name: { a: 1 } }, /Contato/],
    [{ location_address: 'x'.repeat(501) }, /500/],
  ])('refuses %j', (body, message) => {
    expect(() => parseSiteDetails(body)).toThrow(message);
  });
  it('writes only the given columns', () => {
    const params: unknown[] = ['first'];
    expect(siteDetailSets({ contact_email: null, contact_name: 'M' }, params)).toEqual(['contact_name = $2', 'contact_email = $3']);
    expect(params).toEqual(['first', 'M', null]);
    expect(filledDetails({ contact_email: null, contact_name: 'M' })).toEqual({ contact_name: 'M' });
  });
});
