/**
 * Whether the server can send a code right now (iTiger). Asks only the services
 * set up here, so an install without them, or on an isolated network, calls nobody.
 */
import { loadSmsConfig } from './sms/config';
import { requireOpen } from './whatsapp/evolutionClient';
import { whatsAppService } from './whatsapp/WhatsAppService';
import type { CodeChannel } from './phoneCodes';

export type CodeStatus = Record<CodeChannel, boolean>;

const TIMEOUT_MS = 5000;
/** The login page asks without signing in, so the answer is shared for a while. */
const KEEP_MS = 15_000;

async function smsOnline(): Promise<boolean> {
  const config = await loadSmsConfig();
  if (!config) return false;
  // Any answer will do, and it is asked without the key.
  await fetch(config.base_url, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
  return true;
}

async function whatsappOnline(): Promise<boolean> {
  const channel = await whatsAppService.channel();
  if (!channel) return false;
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS); });
  try {
    // The phone's session is open only while Evolution API reaches WhatsApp.
    await Promise.race([requireOpen(channel.config), late]);
    return true;
  } finally {
    clearTimeout(timer);
  }
}

let last: { at: number; status: Promise<CodeStatus> } | null = null;

export function codeStatus(now = Date.now()): Promise<CodeStatus> {
  if (!last || now - last.at > KEEP_MS) {
    const status = Promise.all([smsOnline().catch(() => false), whatsappOnline().catch(() => false)])
      .then(([sms, whatsapp]) => ({ sms, whatsapp }));
    last = { at: now, status };
  }
  return last.status;
}

/** After the settings change, so the page doesn't show the old answer. */
export const forgetCodeStatus = (): void => { last = null; };
