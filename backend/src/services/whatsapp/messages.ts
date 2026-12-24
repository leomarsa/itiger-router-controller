/** The alert types in Portuguese, in the order the settings page lists them. */
export const EVENTS: ReadonlyArray<{ type: string; label: string; emoji: string }> = [
  { type: 'device_offline', label: 'Equipamento fora do ar', emoji: '🔴' },
  { type: 'device_online', label: 'Equipamento voltou', emoji: '🟢' },
  { type: 'high_cpu', label: 'CPU alta', emoji: '🔥' },
  { type: 'high_memory', label: 'Memória alta', emoji: '🔥' },
  { type: 'device_degraded', label: 'Problema de hardware', emoji: '🟠' },
  { type: 'device_health_restored', label: 'Hardware normalizado', emoji: '🟢' },
  { type: 'tunnel_down', label: 'Túnel fora do ar', emoji: '🚇' },
  { type: 'ppp_mass_drop', label: 'Queda de clientes no concentrador', emoji: '📉' },
  { type: 'ppp_user_down', label: 'Cliente PPP desconectado', emoji: '🔴' },
  { type: 'ppp_user_up', label: 'Cliente PPP reconectado', emoji: '🟢' },
  { type: 'wireguard_stale', label: 'WireGuard sem resposta', emoji: '🔌' },
  { type: 'routing_peer_down', label: 'Vizinho BGP/OSPF fora', emoji: '🛣️' },
  { type: 'interface_errors', label: 'Erros na interface', emoji: '📉' },
  { type: 'interface_flapping', label: 'Interface oscilando', emoji: '🔁' },
  { type: 'optic_degraded', label: 'Nível de luz da fibra', emoji: '🔦' },
  { type: 'mlag_degraded', label: 'MLAG com problema', emoji: '🔗' },
  { type: 'cve_active', label: 'Vulnerabilidade no RouterOS', emoji: '🛡️' },
  { type: 'device_identity_changed', label: 'Identidade do equipamento mudou', emoji: '🛑' },
  { type: 'firmware_update_available', label: 'Atualização de firmware disponível', emoji: '🔄' },
  { type: 'config_drift', label: 'Configuração alterada', emoji: '📝' },
  { type: 'device_discovered', label: 'Novo equipamento encontrado', emoji: '🔍' },
  { type: 'log_error', label: 'Erro no log', emoji: '❌' },
  { type: 'log_warning', label: 'Aviso no log', emoji: '⚠️' },
  { type: 'cert_expiry', label: 'Certificado perto de vencer', emoji: '🔐' },
  { type: 'device_cert_renewal_failed', label: 'Falha ao renovar certificado', emoji: '🔐' },
  { type: 'platform_backup_failed', label: 'Falha no backup do painel', emoji: '💾' },
  { type: 'scheduled_command_failed', label: 'Falha em comando agendado', emoji: '⏰' },
];

const BY_TYPE = new Map(EVENTS.map((e) => [e.type, e]));
export const EVENT_TYPES: ReadonlySet<string> = new Set(BY_TYPE.keys());

export const VARIABLES = ['icone', 'alerta', 'equipamento', 'mensagem', 'detalhes', 'horario'] as const;

export const DEFAULT_TEMPLATE = [
  '{icone} *{alerta}*',
  'Equipamento: {equipamento}',
  '{mensagem}',
  '{detalhes}',
  'Horário: {horario}',
  '_iTiger Router Controller_',
].join('\n');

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
  [/^(.{1,200}) memory has been at (\d+)% or more for (\d+) minutes \(alert at (\d+)%\)\.$/, 'Memória de $1 em $2% ou mais há $3 minutos (alerta em $4%).'],
  [/^(\d+) of (\d+) PPP clients on (.{1,200}) disconnected within 10 minutes \((\d+)%\)\. (\d+) still connected\.$/,
    '$1 de $2 clientes de $3 caíram em até 10 minutos ($4%). Continuam conectados: $5.'],
  [/^PPP client (.{1,400}) on (.{1,200}) has been disconnected for (\d+) min\.$/, 'Cliente $1 em $2 está desconectado há $3 min.'],
  [/^PPP client (.{1,400}) on (.{1,200}) is connected again\.$/, 'Cliente $1 em $2 voltou a conectar.'],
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

export function localTime(at: Date, timeZone: string): string {
  const format = (tz: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: tz, dateStyle: 'short', timeStyle: 'short' }).format(at);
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
export function renderAlert(templates: Record<string, string>, alert: AlertText): string {
  const own = new Map(Object.entries(templates));
  const template = own.get(alert.eventType) || own.get('default') || DEFAULT_TEMPLATE;
  const event = BY_TYPE.get(alert.eventType);
  const details = alert.details && alert.details !== alert.message ? alert.details : '';
  const values = new Map<string, string>([
    ['icone', event?.emoji ?? '🔔'],
    ['alerta', event?.label ?? alert.eventType],
    ['equipamento', plain(alert.deviceName ?? '')],
    ['mensagem', plain(translateMessage(alert.message))],
    ['detalhes', plain(details.length > MAX_DETAILS ? `${details.slice(0, MAX_DETAILS)}…` : details)],
    ['horario', localTime(alert.at, alert.timeZone)],
  ]);
  return template.split('\n').flatMap((line) => {
    const used = [...line.matchAll(/\{([a-z]+)\}/g)].map((m) => m[1]).filter((name) => values.has(name));
    if (used.length > 0 && used.every((name) => !values.get(name))) return [];
    return [line.replace(/\{([a-z]+)\}/g, (whole, name: string) => values.get(name) ?? whole)];
  }).join('\n').trim();
}
