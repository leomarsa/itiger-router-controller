import type { Language } from '../../utils/language';

/** The alert types, in the order the settings page lists them. */
export const EVENTS: ReadonlyArray<{ type: string; label: string; en: string; emoji: string }> = [
  { type: 'device_offline', label: 'Equipamento fora do ar', en: 'Device offline', emoji: '🔴' },
  { type: 'device_online', label: 'Equipamento voltou', en: 'Device back online', emoji: '🟢' },
  { type: 'high_cpu', label: 'CPU alta', en: 'High CPU', emoji: '🔥' },
  { type: 'high_memory', label: 'Memória alta', en: 'High memory', emoji: '🔥' },
  { type: 'high_temperature', label: 'Temperatura alta', en: 'High temperature', emoji: '🌡️' },
  { type: 'device_degraded', label: 'Problema de hardware', en: 'Hardware problem', emoji: '🟠' },
  { type: 'device_health_restored', label: 'Hardware normalizado', en: 'Hardware back to normal', emoji: '🟢' },
  { type: 'tunnel_down', label: 'Túnel fora do ar', en: 'Tunnel down', emoji: '🚇' },
  { type: 'ppp_mass_drop', label: 'Queda de clientes no concentrador', en: 'Clients dropped on the concentrator', emoji: '📉' },
  { type: 'ppp_user_down', label: 'Cliente PPP desconectado', en: 'PPP client disconnected', emoji: '🔴' },
  { type: 'ppp_user_up', label: 'Cliente PPP reconectado', en: 'PPP client reconnected', emoji: '🟢' },
  { type: 'ptp_link_down', label: 'Enlace PtP fora do ar', en: 'PtP link down', emoji: '🔴' },
  { type: 'ptp_link_up', label: 'Enlace PtP voltou', en: 'PtP link back up', emoji: '🟢' },
  { type: 'ptp_signal_low', label: 'Sinal baixo no enlace PtP', en: 'PtP link signal low', emoji: '📶' },
  { type: 'ptp_rate_low', label: 'Taxa baixa no enlace PtP', en: 'PtP link rate low', emoji: '🐢' },
  { type: 'wireguard_stale', label: 'WireGuard sem resposta', en: 'WireGuard not answering', emoji: '🔌' },
  { type: 'routing_peer_down', label: 'Vizinho BGP/OSPF fora', en: 'BGP/OSPF neighbor down', emoji: '🛣️' },
  { type: 'interface_errors', label: 'Erros na interface', en: 'Interface errors', emoji: '📉' },
  { type: 'interface_flapping', label: 'Interface oscilando', en: 'Interface flapping', emoji: '🔁' },
  { type: 'optic_degraded', label: 'Nível de luz da fibra', en: 'Fiber light level', emoji: '🔦' },
  { type: 'mlag_degraded', label: 'MLAG com problema', en: 'MLAG problem', emoji: '🔗' },
  { type: 'cve_active', label: 'Vulnerabilidade no RouterOS', en: 'RouterOS vulnerability', emoji: '🛡️' },
  { type: 'device_identity_changed', label: 'Identidade do equipamento mudou', en: 'Device identity changed', emoji: '🛑' },
  { type: 'firmware_update_available', label: 'Atualização de firmware disponível', en: 'Firmware update available', emoji: '🔄' },
  { type: 'config_drift', label: 'Configuração alterada', en: 'Configuration changed', emoji: '📝' },
  { type: 'device_discovered', label: 'Novo equipamento encontrado', en: 'New device found', emoji: '🔍' },
  { type: 'log_error', label: 'Erro no log', en: 'Log error', emoji: '❌' },
  { type: 'log_warning', label: 'Aviso no log', en: 'Log warning', emoji: '⚠️' },
  { type: 'cert_expiry', label: 'Certificado perto de vencer', en: 'Certificate about to expire', emoji: '🔐' },
  { type: 'device_cert_renewal_failed', label: 'Falha ao renovar certificado', en: 'Certificate renewal failed', emoji: '🔐' },
  { type: 'platform_backup_failed', label: 'Falha no backup do painel', en: 'Panel backup failed', emoji: '💾' },
  { type: 'scheduled_command_failed', label: 'Falha em comando agendado', en: 'Scheduled command failed', emoji: '⏰' },
];

const BY_TYPE = new Map(EVENTS.map((e) => [e.type, e]));
export const EVENT_TYPES: ReadonlySet<string> = new Set(BY_TYPE.keys());

export const VARIABLES = ['icone', 'alerta', 'equipamento', 'mensagem', 'detalhes', 'horario'] as const;

/** What the settings page lists. */
export const eventNames = (language: Language) => EVENTS.map((e) => ({ type: e.type, label: language === 'en' ? e.en : e.label, emoji: e.emoji }));

const DEFAULT_TEMPLATE_PT = [
  '{icone} *{alerta}*',
  'Equipamento: {equipamento}',
  '{mensagem}',
  '{detalhes}',
  'Horário: {horario}',
  '_iTiger Router Controller_',
].join('\n');
const DEFAULT_TEMPLATE_EN = DEFAULT_TEMPLATE_PT.replace('Equipamento:', 'Device:').replace('Horário:', 'Time:');
/** The variables keep their names in both: saved texts have them. */
export const defaultTemplate = (language: Language) => (language === 'en' ? DEFAULT_TEMPLATE_EN : DEFAULT_TEMPLATE_PT);

export const testMessage = (language: Language) => (language === 'en'
  ? "✅ *iTiger Router Controller test*\nYour devices' alerts will arrive here."
  : '✅ *Teste do iTiger Router Controller*\nOs alertas dos seus equipamentos vão chegar por aqui.');

/**
 * The everyday messages, which the services write in English. The rest go out
 * as written: they carry technical detail that a pattern would get wrong.
 */
const MESSAGES: Array<[RegExp, string]> = [
  [/^(.{1,200}) is back online$/, '$1 voltou a responder.'],
  [/^(.{1,200}) is offline: ([^]*)$/, '$1 está fora do ar. Motivo: $2'],
  [/^(.{1,200}) is still offline after a reboot, firmware upgrade or maintenance window: ([^]*)$/,
    '$1 continua fora do ar depois de reinício, atualização ou manutenção. Motivo: $2'],
  [/^Site (.{1,200}): (\d+) of (\d+) devices stopped answering within (\d+) minutes\.[^]*$/,
    'Site $1: $2 de $3 equipamentos pararam de responder em $4 minutos. O mais provável é o link do site ou o caminho até ele.'],
  [/^Site (.{1,200}): devices are answering again after going quiet together\.$/, 'Site $1: os equipamentos voltaram a responder.'],
  [/^(.{1,200}) has a firmware update available: (.{1,100})$/, '$1 tem atualização de firmware disponível: $2'],
  [/^(.{1,200}) CPU has been at (\d+)% or more for (\d+) minutes \(alert at (\d+)%\)\.$/, 'CPU de $1 em $2% ou mais há $3 minutos (alerta em $4%).'],
  [/^(.{1,200}) temperature is (\d+) °C \(alert at (\d+) °C\)\.$/, 'Temperatura de $1 em $2 °C (alerta em $3 °C).'],
  [/^(.{1,200}) memory has been at (\d+)% or more for (\d+) minutes \(alert at (\d+)%\)\.$/, 'Memória de $1 em $2% ou mais há $3 minutos (alerta em $4%).'],
  [/^(\d+) of (\d+) PPP clients on (.{1,200}) disconnected within 10 minutes \((\d+)%\)\. (\d+) still connected\.$/,
    '$1 de $2 clientes de $3 caíram em até 10 minutos ($4%). Continuam conectados: $5.'],
  [/^PPP client (.{1,400}) on (.{1,200}) has been disconnected for (\d+) min\.$/, 'Cliente $1 em $2 está desconectado há $3 min.'],
  [/^PPP client (.{1,400}) on (.{1,200}) is connected again\.$/, 'Cliente $1 em $2 voltou a conectar.'],
  [/^Wireless link (.{1,620}) has been down for (\d+) min\.$/, 'Enlace $1 fora do ar há $2 min.'],
  [/^Wireless link (.{1,620}) is up again\.$/, 'Enlace $1 voltou.'],
  [/^Wireless link (.{1,620}): signal at (.{1,255}) is (-\d+) dBm, (\d+) dB below its usual (-\d+) dBm\.$/,
    'Enlace $1: sinal em $2 está em $3 dBm, $4 dB abaixo do normal ($5 dBm).'],
  [/^Wireless link (.{1,620}): (.{1,255}) is transmitting at (\d+) Mbps, (\d+)% below its usual (\d+) Mbps\.$/,
    'Enlace $1: $2 transmite a $3 Mbps, $4% abaixo do normal ($5 Mbps).'],
];

export function translateMessage(message: string): string {
  for (const [pattern, text] of MESSAGES) {
    if (pattern.test(message)) return message.replace(pattern, text);
  }
  return message;
}

/** WhatsApp reads *, _, ~ and ` as formatting, and names and logs come from devices. */
const plain = (text: string) => text.replace(/[*_~`]/g, (c) => `${c}\u200b`);

/** WhatsApp accepts far more, but a diff that long is unreadable on a phone. */
const MAX_DETAILS = 1500;

/** Day before month in both languages. */
export function localTime(at: Date, timeZone: string, language: Language = 'pt-BR'): string {
  const format = (tz: string) => new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'pt-BR', { timeZone: tz, dateStyle: 'short', timeStyle: 'short' }).format(at);
  try {
    return timeZone === 'UTC' ? `${format('UTC')} UTC` : format(timeZone);
  } catch {
    return `${format('UTC')} UTC`;
  }
}

export interface AlertText {
  eventType: string;
  message: string;
  deviceName?: string;
  details?: string;
  at: Date;
  timeZone: string;
}

/**
 * Fills a template. A line whose variables are all empty is left out, so
 * "Equipamento: {equipamento}" disappears from an alert about no device.
 */
export function renderAlert(templates: Record<string, string>, alert: AlertText, language: Language = 'pt-BR'): string {
  const own = new Map(Object.entries(templates));
  const template = own.get(alert.eventType) || own.get('default') || defaultTemplate(language);
  const event = BY_TYPE.get(alert.eventType);
  const details = alert.details && alert.details !== alert.message ? alert.details : '';
  const values = new Map<string, string>([
    ['icone', event?.emoji ?? '🔔'],
    ['alerta', (language === 'en' ? event?.en : event?.label) ?? alert.eventType],
    ['equipamento', plain(alert.deviceName ?? '')],
    ['mensagem', plain(language === 'en' ? alert.message : translateMessage(alert.message))],
    ['detalhes', plain(details.length > MAX_DETAILS ? `${details.slice(0, MAX_DETAILS)}…` : details)],
    ['horario', localTime(alert.at, alert.timeZone, language)],
  ]);
  return template.split('\n').flatMap((line) => {
    const used = [...line.matchAll(/\{([a-z]+)\}/g)].map((m) => m[1]).filter((name) => values.has(name));
    if (used.length > 0 && used.every((name) => !values.get(name))) return [];
    return [line.replace(/\{([a-z]+)\}/g, (whole, name: string) => values.get(name) ?? whole)];
  }).join('\n').trim();
}
