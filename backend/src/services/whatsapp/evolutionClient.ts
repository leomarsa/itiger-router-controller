import * as http from 'http';
import * as https from 'https';
import { resolveAlertTarget } from '../../utils/alertTarget';

/**
 * The few Evolution API calls the module makes, checked against its source at
 * 2.3.7 (https://github.com/EvolutionAPI/evolution-api).
 *
 * Nothing the server says is passed on as it came: an address pointed at some
 * internal service must not become a way to read that service's replies. Only
 * known fields, checked for shape, leave this file.
 */
export interface EvolutionServer { server_url: string; instance: string; api_key: string }

/**
 * `setup`: the server, key, instance or phone session is at fault, so every
 * message would fail the same way. `recipient`: this number can't receive.
 * `temporary`: worth trying again.
 */
export class EvolutionError extends Error {
  constructor(message: string, readonly kind: 'setup' | 'recipient' | 'temporary') { super(message); }
}

const MAX_ANSWER = 4 * 1024 * 1024;

async function call(server: EvolutionServer, method: 'GET' | 'POST', path: string, body?: unknown, timeout = 20_000): Promise<{ status: number; data: unknown }> {
  const url = new URL(`${server.server_url}${path}`);
  const isHttps = url.protocol === 'https:';
  const payload = body === undefined ? null : JSON.stringify(body);
  let address: string;
  try {
    // Checked and pinned before connecting: see utils/alertTarget.ts.
    address = await resolveAlertTarget(url.hostname);
  } catch (err) {
    throw new EvolutionError(/inside the manager/.test((err as Error).message)
      ? 'Esse endereço aponta para o próprio painel. Use o IP ou o domínio do servidor da Evolution API.'
      : `Não foi possível encontrar o servidor ${url.hostname}.`, 'setup');
  }
  return new Promise((resolve, reject) => {
    const fail = (message: string) => reject(new EvolutionError(message, 'setup'));
    const req = (isHttps ? https : http).request({
      host: address,
      port: url.port || (isHttps ? 443 : 80),
      path: url.pathname + url.search,
      method,
      servername: isHttps ? url.hostname.replace(/^\[|\]$/g, '') : undefined,
      timeout,
      headers: {
        Host: url.host,
        apikey: server.api_key,
        ...(payload === null ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }),
      },
    }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_ANSWER) req.destroy(new Error('answer too large')); else chunks.push(chunk);
      });
      res.on('error', () => fail('A resposta da Evolution API foi interrompida.'));
      res.on('end', () => {
        let data: unknown = null;
        try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* not JSON: left as null */ }
        resolve({ status: res.statusCode ?? 0, data });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (err: NodeJS.ErrnoException) => {
      if (err.message === 'timeout') fail('A Evolution API não respondeu a tempo.');
      else if (/CERT|SELF_SIGNED|ALTNAME|SSL/.test(err.code ?? '')) fail('O certificado HTTPS do servidor da Evolution API não é válido.');
      else fail('Não foi possível conectar ao servidor da Evolution API.');
    });
    if (payload !== null) req.write(payload);
    req.end();
  });
}

function field(data: unknown, ...path: string[]): unknown {
  let at: unknown = data;
  for (const key of path) at = at && typeof at === 'object' ? new Map(Object.entries(at)).get(key) : undefined;
  return at;
}

function checkSetup(status: number): void {
  if (status === 401 || status === 403) throw new EvolutionError('A Evolution API recusou a chave (API key) para essa instância.', 'setup');
  if (status === 404) throw new EvolutionError('Instância não encontrada nesse servidor. Confira o nome e o endereço.', 'setup');
}

const instancePath = (server: EvolutionServer) => encodeURIComponent(server.instance);

export type ConnectionState = 'open' | 'connecting' | 'close';

export async function connectionState(server: EvolutionServer): Promise<ConnectionState> {
  const { status, data } = await call(server, 'GET', `/instance/connectionState/${instancePath(server)}`);
  checkSetup(status);
  const state = field(data, 'instance', 'state');
  if (state === 'open' || state === 'connecting' || state === 'close') return state;
  if (status >= 500) throw new EvolutionError(`A Evolution API respondeu com erro HTTP ${status}.`, 'setup');
  throw new EvolutionError('Esse endereço não respondeu como uma Evolution API.', 'setup');
}

/** Throws unless the instance can send now. */
export async function requireOpen(server: EvolutionServer): Promise<void> {
  if (await connectionState(server) !== 'open') {
    throw new EvolutionError('A instância não está conectada ao WhatsApp. Conecte o celular pelo QR code.', 'setup');
  }
}

/** The connected phone and profile name; null when the server doesn't say. The answer also holds the token, which stays here. */
export async function connectedAccount(server: EvolutionServer): Promise<{ number: string | null; profile: string | null }> {
  const { status, data } = await call(server, 'GET', `/instance/fetchInstances?instanceName=${instancePath(server)}`);
  const row: unknown = status === 200 && Array.isArray(data) ? data.find((i) => field(i, 'name') === server.instance) : null;
  const number = /^(\d{8,15})(?::\d+)?@/.exec(String(field(row, 'ownerJid') ?? ''))?.[1] ?? null;
  const profile = field(row, 'profileName');
  return { number, profile: typeof profile === 'string' ? profile.slice(0, 100) : null };
}

/** The QR code to pair the phone, as an image, or null while there is none (already connected, or still starting). */
export async function pairingQr(server: EvolutionServer): Promise<string | null> {
  const { status, data } = await call(server, 'GET', `/instance/connect/${instancePath(server)}`);
  checkSetup(status);
  const image = field(data, 'base64') ?? field(data, 'qrcode', 'base64');
  return typeof image === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image) ? image : null;
}

/** The groups the phone is in. Slow with many groups: the server looks up each one's picture. */
export async function listGroups(server: EvolutionServer): Promise<Array<{ id: string; name: string }>> {
  const { status, data } = await call(server, 'GET', `/group/fetchAllGroups/${instancePath(server)}?getParticipants=false`, undefined, 50_000);
  checkSetup(status);
  if (!Array.isArray(data)) throw new EvolutionError('Não foi possível listar os grupos. Tente de novo em um minuto.', 'temporary');
  return data.flatMap((g: unknown) => {
    const id = field(g, 'id');
    const name = field(g, 'subject');
    return typeof id === 'string' && /^[\d-]{5,40}@g\.us$/.test(id) ? [{ id, name: typeof name === 'string' ? name.slice(0, 100) : id }] : [];
  }).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export async function sendText(server: EvolutionServer, number: string, text: string): Promise<void> {
  const { status, data } = await call(server, 'POST', `/message/sendText/${instancePath(server)}`, { number, text }, 30_000)
    // The message may have gone out even so. Counting it as a try keeps the repeats few.
    .catch((err: Error) => { throw new EvolutionError(err.message, 'temporary'); });
  if (status >= 200 && status < 300) return;
  checkSetup(status);
  // An unknown number comes as 400 with [{ exists: false }]; other 400s are session errors that pass.
  const detail = field(data, 'response', 'message');
  if (status === 400 && Array.isArray(detail) && detail.some((d) => field(d, 'exists') === false)) {
    throw new EvolutionError('Esse número não tem WhatsApp.', 'recipient');
  }
  throw new EvolutionError(`A Evolution API recusou o envio (HTTP ${status}).`, 'temporary');
}
