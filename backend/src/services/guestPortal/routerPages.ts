import type { DeviceCollector } from '../mikrotik/DeviceCollector';
import { GUEST_PAGE_COMMENT } from '../../utils/guestIsolation';
import { PortalError } from './config';
import type { Portal, PortalRouter } from './store';

/**
 * The pages the router itself serves. login.html hands the guest to this
 * server's page; the rest are plain, because a guest with no internet still
 * has to see them. `$(...)` is filled in by RouterOS.
 */
/** Goes up when a page below changes in a way the guests' page counts on. */
export const PAGES_VERSION = 3;
export const PORTAL_DIRECTORY = 'itiger-portal';

const shell = (title: string, body: string, head = ''): string => `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="pragma" content="no-cache"><title>${title}</title>${head}
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:17px/1.5 system-ui,sans-serif;color:#1b1b1b;background:#fff}main{max-width:340px;padding:24px;text-align:center}h1{font-size:26px;line-height:1.2;margin:0 0 8px}a,button{display:inline-block;margin-top:18px;padding:14px 22px;border:0;border-radius:10px;background:#1b1b1b;color:#fff;font:600 17px system-ui,sans-serif;text-decoration:none}</style>
</head><body><main>${body}</main></body></html>
`;

export function routerPages(host: string, publicId: string): Map<string, string> {
  // A form, not an address with the values pasted in: the browser encodes them.
  const login = shell('Wi-Fi', `<form name="go" method="get" action="https://${host}/w/${publicId}">
<input type="hidden" name="mac" value="$(mac)"><input type="hidden" name="link" value="$(link-login-only)"><input type="hidden" name="err" value="$(error)">
<p>Abrindo a página de acesso...</p><button type="submit">Continuar</button></form><script>document.go.submit()</script>`);
  const redirect = shell('Wi-Fi', '<p>Um momento...</p><a href="$(link-redirect)">Continuar</a>', '<meta http-equiv="refresh" content="0; url=$(link-redirect)">');
  return new Map([
    ['login.html', login],
    // A real redirect, as RouterOS's own page gives: it is what phones look for to open the login by themselves.
    ['rlogin.html', `$(if http-status == 302)Hotspot login required$(endif)$(if http-header == "Location")$(link-redirect)$(endif)${redirect}`],
    ['redirect.html', redirect],
    // After the minutes to pay, back to the sale; the address is only followed when it is this page's.
    ['alogin.html', shell('Conectado', `<h1>Internet liberada</h1><p>Pode fechar esta página e navegar.</p><a id="next" href="$(link-redirect)" hidden>Voltar para o pagamento</a>
<script>var a=document.getElementById('next');if(a.href.indexOf('https://${host}/w/${publicId}/compra/')===0){a.hidden=false;location.replace(a.href)}</script>`)],
    ['status.html', shell('Conectado', '<h1>Você está conectado</h1><p>Tempo de uso: $(uptime)</p><a href="$(link-logout)">Sair</a>')],
    ['logout.html', shell('Até logo', '<h1>Você saiu</h1><p>Tempo de uso: $(uptime)</p><a href="$(link-login)">Entrar de novo</a>')],
    ['error.html', shell('Wi-Fi', '<h1>Não foi possível conectar</h1><p>$(error)</p><a href="$(link-login)">Tentar de novo</a>')],
  ]);
}

const PORTAL_COMMENT = GUEST_PAGE_COMMENT;
const HTTPS_PORT = parseInt(process.env.GUEST_HTTPS_PORT || '18443', 10);

/** Put the pages on the router and show them. Nothing changes for guests until every file is there. */
export async function installPages(c: DeviceCollector, portal: Portal, host: string, serverName: string): Promise<PortalRouter> {
  const server = (await c.getHotspotServers()).find((s) => s['name'] === serverName);
  if (!server) throw new PortalError('Hotspot não encontrado neste roteador.', 404);
  const profile = (await c.getHotspotProfiles()).find((p) => p['name'] === server['profile']);
  if (!profile) throw new PortalError('Perfil do hotspot não encontrado neste roteador.', 404);

  const before = profile['html-directory'] || 'hotspot';
  // On routers with little storage only flash/ survives a restart.
  const directory = before.startsWith('flash/') ? `flash/${PORTAL_DIRECTORY}` : PORTAL_DIRECTORY;
  await c.writeHotspotPages(directory, routerPages(host, portal.public_id));

  const [name, port = '443'] = host.split(':');
  await c.allowBeforeLogin(name, PORTAL_COMMENT);
  await c.reachGuestPageLocally(name, port, HTTPS_PORT, PORTAL_COMMENT);
  const loginBy = (profile['login-by'] || '').split(',').filter(Boolean);
  // The page sends the code as typed; without PAP the router expects it scrambled.
  const methods = loginBy.includes('http-pap') ? loginBy : [...loginBy, 'http-pap'];
  await c.setHotspotProfile(profile['.id'], { 'html-directory': directory, 'login-by': methods.join(',') });
  const mine = portal.router?.profile === profile['name'] && before === portal.router.html_directory ? portal.router : null;
  return {
    profile: profile['name'], server: serverName, html_directory: directory, host, pages: PAGES_VERSION, dns_name: profile['dns-name'] || '',
    previous_directory: mine?.previous_directory ?? before, previous_login_by: mine?.previous_login_by ?? (profile['login-by'] || ''),
  };
}

/** Back to the page the router showed before. The files stay, unused. */
export async function removePages(c: DeviceCollector, r: PortalRouter): Promise<void> {
  const profile = (await c.getHotspotProfiles()).find((p) => p['name'] === r.profile);
  // Someone chose other pages meanwhile: theirs stay.
  if (profile && profile['html-directory'] === r.html_directory) {
    await c.setHotspotProfile(profile['.id'], {
      'html-directory': r.previous_directory, ...(r.previous_login_by ? { 'login-by': r.previous_login_by } : {}),
    });
  }
  await c.forgetBeforeLogin(PORTAL_COMMENT);
  await c.forgetGuestPageLocally(PORTAL_COMMENT);
}
