import { lookupCep } from '../cepLookup';

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
/** Answers by host; a missing host is a failed connection. */
function net(answers: { viacep?: () => Response; brasilapi?: () => Response }) {
  return jest.fn(async (url: string | URL | Request) => {
    const answer = String(url).startsWith('https://viacep.com.br/') ? answers.viacep : answers.brasilapi;
    if (!answer) throw new TypeError('fetch failed');
    return answer();
  }) as unknown as jest.MockedFunction<typeof fetch>;
}
const viacep = { cep: '01001-000', logradouro: 'Praça da Sé', complemento: 'lado ímpar', bairro: 'Sé', localidade: 'São Paulo', uf: 'SP' };
const brasilapi = { cep: '01001000', state: 'SP', city: 'São Paulo', neighborhood: 'Sé', street: 'Praça da Sé', service: 'correios' };
const found = { street: 'Praça da Sé', district: 'Sé', city: 'São Paulo', region: 'SP' };

describe('lookupCep', () => {
  it('asks ViaCEP, and only it when it answers', async () => {
    const f = net({ viacep: () => json(viacep) });
    await expect(lookupCep('01001000', f)).resolves.toEqual(found);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['is down', undefined],
    ['refuses', () => json({}, 429)],
    ['sends a page', () => new Response('<html>')],
    ['sends something else', () => json({ hello: 1 })],
  ])('asks BrasilAPI when ViaCEP %s', async (_name, answer) => {
    await expect(lookupCep('01001000', net({ viacep: answer, brasilapi: () => json(brasilapi) }))).resolves.toEqual(found);
  });
  it('gives a town’s single CEP without street or district', async () => {
    await expect(lookupCep('78000000', net({ viacep: () => json({ ...viacep, logradouro: '', bairro: '' }) })))
      .resolves.toMatchObject({ street: '', district: '', city: 'São Paulo' });
  });
  it('says when the CEP does not exist', async () => {
    for (const erro of [true, 'true']) {
      await expect(lookupCep('99999999', net({ viacep: () => json({ erro }) }))).rejects.toMatchObject({ status: 404 });
    }
    await expect(lookupCep('99999999', net({ brasilapi: () => json({}, 404) }))).rejects.toMatchObject({ status: 404 });
  });
  it('says when nobody answers', async () => {
    await expect(lookupCep('01001000', net({}))).rejects.toMatchObject({ status: 502 });
  });
});
