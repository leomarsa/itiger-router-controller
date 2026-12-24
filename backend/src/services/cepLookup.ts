import { BRAZIL_STATES } from '../utils/organization';

/**
 * The address of a Brazilian postal code (CEP), from ViaCEP or, when it
 * doesn't answer, BrasilAPI. Both are free and take no key.
 *
 * Asked by the server, not the browser: the page's Content-Security-Policy
 * stays closed, and the switch in Dark Site Mode is enforced in one place.
 * Only known fields, checked for type and size, are passed on.
 */
export interface CepAddress { street: string; district: string; city: string; region: string }

export class CepLookupError extends Error {
  constructor(message: string, readonly status: 404 | 502) { super(message); }
}

type Fetch = typeof fetch;

const clean = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 120) : '');

function address(street: unknown, district: unknown, city: unknown, region: unknown): CepAddress {
  const out = { street: clean(street), district: clean(district), city: clean(city), region: clean(region) };
  if (!out.city || !BRAZIL_STATES.has(out.region)) throw new Error('unexpected answer');
  return out;
}

async function read(fetcher: Fetch, url: string): Promise<{ status: number; data: Record<string, unknown> }> {
  const res = await fetcher(url, { headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(6_000) });
  if (!res.ok) {
    // Nothing here reads the body, and an unread one holds its connection.
    await res.body?.cancel().catch(() => undefined);
    return { status: res.status, data: {} };
  }
  const data: unknown = await res.json();
  return { status: res.status, data: data && typeof data === 'object' ? (data as Record<string, unknown>) : {} };
}

/** Each gives the address, null when the CEP doesn't exist, or throws when it can't tell. */
const SOURCES: ((fetcher: Fetch, cep: string) => Promise<CepAddress | null>)[] = [
  async (fetcher, cep) => {
    const { status, data } = await read(fetcher, `https://viacep.com.br/ws/${cep}/json/`);
    if (status !== 200) throw new Error(`HTTP ${status}`);
    // Sent as true or "true", depending on the version.
    if (String(data.erro) === 'true') return null;
    return address(data.logradouro, data.bairro, data.localidade, data.uf);
  },
  async (fetcher, cep) => {
    const { status, data } = await read(fetcher, `https://brasilapi.com.br/api/cep/v2/${cep}`);
    if (status === 404) return null;
    if (status !== 200) throw new Error(`HTTP ${status}`);
    return address(data.street, data.neighborhood, data.city, data.state);
  },
];

export async function lookupCep(cep: string, fetcher: Fetch = fetch): Promise<CepAddress> {
  for (const source of SOURCES) {
    let found: CepAddress | null;
    try {
      found = await source(fetcher, cep);
    } catch {
      continue;
    }
    if (found) return found;
    throw new CepLookupError('CEP não encontrado. Confira os números ou preencha o endereço.', 404);
  }
  throw new CepLookupError('A consulta de CEP não respondeu. Preencha o endereço ou tente de novo.', 502);
}
