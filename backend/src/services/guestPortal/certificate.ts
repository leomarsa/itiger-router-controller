import { readFile, writeFile } from 'fs/promises';
import { PortalError } from './config';

/**
 * What nginx's entrypoint, which asks Let's Encrypt for the page's
 * certificate, left written: a line with the state and the time, and under a
 * failure what Certbot said.
 */
const STATUS_FILE = '/certs/portal-certificate';
const RETRY_FILE = '/certs/portal-retry';

export type CertificateProblem = 'unreachable' | 'other_server' | 'dns' | 'limit' | 'offline' | 'other';
export interface CertificateState { state: 'asking' | 'ok' | 'failed'; at: string; problem: CertificateProblem | null }

/** In this order: a report of one failure can mention words of the next ones. */
const PROBLEMS: [CertificateProblem, RegExp][] = [
  ['limit', /rateLimited|too many (certificates|failed|requests)/i],
  ['offline', /Failed to establish a new connection|NameResolutionError|Temporary failure in name resolution|Max retries exceeded/i],
  ['dns', /NXDOMAIN|DNS problem|no valid A(AAA)? records|:dns\b|Type:\s*dns/i],
  ['unreachable', /Timeout during connect|Connection refused|Connection reset|No route to host|Type:\s*connection/i],
  ['other_server', /Invalid response from|Type:\s*unauthorized/i],
];

export function parseCertificate(text: string): CertificateState | null {
  const [first = '', ...rest] = text.split('\n');
  const m = /^(asking|ok|failed) (\d{4}-[\dTZ:.-]+)$/.exec(first.trim());
  if (!m) return null;
  const state = m[1] as CertificateState['state'];
  const said = rest.join('\n');
  return { state, at: m[2]!, problem: state === 'failed' ? PROBLEMS.find(([, re]) => re.test(said))?.[0] ?? 'other' : null };
}

export const readCertificate = async (): Promise<CertificateState | null> => parseCertificate(await readFile(STATUS_FILE, 'utf8').catch(() => ''));

/** Let's Encrypt refuses a name for an hour after five failures, so not all at once. */
const WAIT_MS = 5 * 60_000;

export async function askAgain(): Promise<void> {
  const last = await readCertificate();
  if (last?.state === 'asking' && Date.now() - Date.parse(last.at) < WAIT_MS) throw new PortalError('O pedido já está em andamento. Espere um minuto.', 409);
  if (last?.state === 'failed' && Date.now() - Date.parse(last.at) < WAIT_MS) {
    throw new PortalError("Espere 5 minutos entre um pedido e outro. O Let's Encrypt bloqueia o domínio por uma hora depois de 5 falhas.", 429);
  }
  await writeFile(RETRY_FILE, '', { mode: 0o600 });
}
