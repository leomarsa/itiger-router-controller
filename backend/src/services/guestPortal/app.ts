import { randomBytes } from 'crypto';
import QRCode from 'qrcode';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { queryOne } from '../../config/database';
import { countHit, rateLimitRedis } from '../../middleware/rateLimitRedis';
import { internetAllowed } from '../../utils/darkSite';
import { limiterAddress } from '../../utils/clientIp';
import { logSafe } from '../../utils/logSafe';
import { CepLookupError, lookupCep } from '../cepLookup';
import { isRestoring } from '../platformBackup/service';
import { createShortLogin, loginUrl, nextFree, recordAccess } from './access';
import { PortalError } from './config';
import { fontFile, guestPage, loginError, requestPage, salePage, saleState, SCRIPT, textPage, type PageOptions } from './page';
import { buy, enterWith, openPurchaseOf, payingUntil, plansOf, purchaseOf, refresh, timeToPay, type Purchase } from './purchases';
import { cpfHash, createDataRequest, createRegistration, guestData, parseGuest, registrationByToken, updateRegistration, type GuestData } from './registrations';
import { openPortal, textOf, type Portal } from './store';

/**
 * What guests on the Wi-Fi reach, on a port of its own. Nothing of the panel
 * is here: no sign-in, no /api, no file of its interface. nginx sends the
 * guests' address to this server and never to the other one.
 */
const COOKIE = 'cadastro';
const DAYS_30 = 30 * 86_400;

const macOf = (raw: unknown): string | null => (typeof raw === 'string' && /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/i.test(raw) ? raw.toUpperCase() : null);

function cookie(req: Request): string | undefined {
  return req.headers.cookie?.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
}

export function guestApp(): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    const nonce = randomBytes(16).toString('base64');
    res.locals.nonce = nonce;
    res.set({
      'Content-Security-Policy': `default-src 'none'; script-src 'self'; style-src 'nonce-${nonce}'; img-src 'self' data:; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
      // The page's address carries the phone's MAC: it goes to no other site.
      'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store',
    });
    next();
  });
  app.get('/health', (_req, res) => { res.json({ status: 'ok' }); });
  app.get('/estatico/visitante.js', (_req, res) => { res.type('application/javascript').set('Cache-Control', 'public, max-age=300').send(SCRIPT); });
  app.get('/estatico/fonte/:key', (req, res) => {
    const file = fontFile(req.params.key);
    if (!file) { res.status(404).end(); return; }
    res.type('font/woff2').set('Cache-Control', 'public, max-age=2592000').send(file);
  });
  app.use((_req, res, next) => {
    if (!isRestoring()) { next(); return; }
    res.status(503).json({ error: 'Voltamos em um instante. Tente de novo.' });
  });
  // A whole event can come from one address, so these are only a ceiling; the
  // tighter count is by phone.
  app.use(rateLimitRedis({ windowSec: 60, max: 600, keyPrefix: 'guest-all', allMethods: true }));
  app.use(express.json({ limit: '20kb' }));

  app.param('id', (req, res, next, id: string) => {
    if (!/^\w{8,32}$/.test(id)) { res.status(404).type('text').send('Página não encontrada.'); return; }
    openPortal(id).then((portal) => {
      if (!portal) { res.status(404).type('text').send('Página não encontrada.'); return; }
      res.locals.portal = portal;
      next();
    }, next);
  });

  const portalOf = (res: Response) => res.locals.portal as Portal;
  const options = (res: Response): PageOptions => ({
    nonce: res.locals.nonce as string, logo: portalOf(res).logo, base: `/w/${portalOf(res).public_id}`, fontUrl: (k) => `/estatico/fonte/${k}`,
  });

  app.get('/w/:id', async (req, res) => {
    const portal = portalOf(res);
    const known = await registrationByToken(portal.id, portal.text_id!, cookie(req));
    const [plans, sale] = await Promise.all([plansOf(portal), known ? openPurchaseOf(known.id) : null]);
    res.type('html').send(guestPage(portal.config, options(res), {
      registered: known !== null, email: known !== null && !!guestData(known).email, error: loginError(req.query.err), plans, sale,
    }));
  });
  app.get('/w/:id/privacidade', async (_req, res) => {
    res.type('html').send(textPage(portalOf(res).config, options(res), 'Aviso de privacidade', (await textOf(portalOf(res).text_id))!.privacy));
  });
  app.get('/w/:id/termos', async (_req, res) => {
    res.type('html').send(textPage(portalOf(res).config, options(res), 'Termos de uso', (await textOf(portalOf(res).text_id))!.terms));
  });
  app.get('/w/:id/meus-dados', (_req, res) => { res.type('html').send(requestPage(portalOf(res).config, options(res))); });

  app.get('/w/:id/cep/:cep', rateLimitRedis({ windowSec: 60, max: 120, keyPrefix: 'guest-cep', allMethods: true }), async (req, res) => {
    if (!portalOf(res).config.ask_address) { res.status(404).json({ error: 'Esta página não pede endereço.' }); return; }
    const cep = String(req.params.cep);
    if (!/^\d{8}$/.test(cep)) { res.status(400).json({ error: 'CEP inválido. Ele tem 8 números.' }); return; }
    const row = await queryOne<{ value: unknown }>(`SELECT value FROM app_settings WHERE key = 'cep_lookup_enabled'`);
    if (!internetAllowed({ cep_lookup_enabled: row?.value }, 'cep_lookup_enabled')) { res.status(403).json({ error: 'Preencha o endereço.' }); return; }
    res.json(await lookupCep(cep));
  });

  /** Too many tries from one phone, or from one address when the phone isn't known. */
  const slowDown = async (portal: Portal, req: Request, mac: string | null): Promise<void> => {
    const { count } = await countHit(`rl:guest-in:${portal.id}:${limiterAddress(req.ip)}:${mac ?? '-'}`, 60);
    if (count > (mac ? 15 : 60)) throw new PortalError('Muitas tentativas. Espere um minuto.', 429);
  };

  /** Who is asking: this phone's registration, or the one in the form. `allowed` runs before anything is kept. */
  async function identify(req: Request, res: Response, buying: boolean, allowed: (hash: string) => Promise<void>): Promise<{ id: number; data: GuestData }> {
    const portal = portalOf(res);
    const body = req.body as Record<string, unknown>;
    const guest = await registrationByToken(portal.id, portal.text_id!, cookie(req));
    const saved = guest && guestData(guest);
    if (guest && saved && body.name === undefined && body.first_name === undefined && (!buying || saved.email)) {
      await allowed(guest.cpf_hash);
      return { id: guest.id, data: saved };
    }
    if (body.adult !== true) throw new PortalError('O cadastro é feito por quem tem 18 anos ou mais.');
    if (body.accept !== true) throw new PortalError('Para continuar, leia o aviso de privacidade e aceite os termos de uso.');
    const data = parseGuest(body, portal.config.ask_address, buying ? 'yes' : 'no');
    const hash = await cpfHash(data.cpf);
    await allowed(hash);
    // The same person trying again, after the router didn't answer for example.
    if (guest && saved && guest.cpf_hash === hash) {
      const all = { ...data, ...(!data.email && saved.email ? { email: saved.email } : {}) };
      await updateRegistration(guest.id, all);
      return { id: guest.id, data: all };
    }
    const made = await createRegistration(portal.id, portal.text_id!, data, (req.ip ?? '').replace(/^::ffff:/, ''));
    res.cookie(COOKIE, made.token, { httpOnly: true, secure: true, sameSite: 'lax', path: `/w/${portal.public_id}`, maxAge: DAYS_30 * 1000 });
    return { id: made.id, data };
  }

  app.post('/w/:id/entrar', async (req, res) => {
    const portal = portalOf(res);
    const body = req.body as Record<string, unknown>;
    const mac = macOf(body.mac);
    await slowDown(portal, req, mac);

    const free = body.kind === 'free';
    // Whoever bought gets a code too, so it has to be possible to type one.
    if (free ? !portal.config.free : !portal.config.voucher && !portal.config.pix) throw new PortalError('Esta forma de acesso não está disponível aqui.');
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (!free && !/^[\w.@-]{1,64}$/.test(code)) throw new PortalError('Digite o código que você recebeu.');
    // Before anything is kept: outside the venue's Wi-Fi there is nothing to log in to.
    loginUrl(body.link, portal.router, 'x', 'x');

    const guest = await identify(req, res, false, async (hash) => { if (free) await refuseSecondFree(portal, hash, mac); });
    if (free) {
      const login = await createShortLogin(portal, 'free', portal.config.free_minutes);
      await recordAccess(guest.id, 'free', login.username, mac);
      res.json({ go: loginUrl(body.link, portal.router, login.username, login.password) });
    } else {
      await recordAccess(guest.id, 'voucher', code, mac);
      res.json({ go: loginUrl(body.link, portal.router, code, '') });
    }
  });

  // ─── Buying by Pix ───────────────────────────────────────────────────────

  app.post('/w/:id/comprar', async (req, res) => {
    const portal = portalOf(res);
    const body = req.body as Record<string, unknown>;
    const mac = macOf(body.mac);
    await slowDown(portal, req, mac);
    loginUrl(body.link, portal.router, 'x', 'x');
    const link = String(body.link);
    if (link.length > 300) throw new PortalError('Conecte-se ao Wi-Fi do local e abra esta página de novo.');
    if (!(await plansOf(portal)).some((p) => p.id === body.plan)) throw new PortalError('Este plano não está mais à venda. Atualize a página.', 409);
    const guest = await identify(req, res, true, async () => undefined);
    // Each charge is a request to the gateway, in the seller's name.
    const { count } = await countHit(`rl:guest-buy:${guest.id}`, 3600);
    if (count > 10) throw new PortalError('Muitas tentativas. Tente de novo mais tarde.', 429);
    res.status(201).json({ page: `/w/${portal.public_id}/compra/${await buy(portal, guest.id, guest.data, body.plan, mac, link)}` });
  });

  // Whoever has the address of a sale may pay it: the phone's Wi-Fi window and
  // its browser don't share cookies. It says nothing about the buyer.
  app.param('sale', (req, res, next, id: string) => {
    if (!/^\w{24}$/.test(id)) { res.status(404).type('text').send('Página não encontrada.'); return; }
    purchaseOf(portalOf(res), id).then((sale) => {
      if (!sale) { res.status(404).type('text').send('Página não encontrada.'); return; }
      res.locals.sale = sale;
      next();
    }, next);
  });
  const saleOf = (res: Response) => res.locals.sale as Purchase;

  app.get('/w/:id/compra/:sale', async (req, res) => {
    const sale = (await refresh(saleOf(res).id))!;
    const qr = sale.status === 'pending' && sale.pix_code ? await QRCode.toString(sale.pix_code, { type: 'svg', margin: 2 }) : '';
    // `livre` and `dentro` are only in the address a phone goes to after it was let in, to pay or with the code.
    const until = req.query.livre === '1' && sale.status === 'pending' ? await payingUntil(portalOf(res), sale) : null;
    res.type('html').send(salePage(portalOf(res).config, options(res), sale, qr, until, req.query.dentro === '1'));
  });
  app.get('/w/:id/compra/:sale/estado', async (_req, res) => {
    const sale = (await refresh(saleOf(res).id))!;
    res.json({ state: saleState(sale) });
  });
  const backTo = (res: Response, why: 'livre' | 'dentro') => `https://${portalOf(res).router?.host ?? ''}/w/${portalOf(res).public_id}/compra/${saleOf(res).public_id}?${why}=1`;
  app.post('/w/:id/compra/:sale/navegar', async (req, res) => {
    const portal = portalOf(res);
    await slowDown(portal, req, saleOf(res).mac);
    res.json({ go: await timeToPay(portal, saleOf(res), backTo(res, 'livre')) });
  });
  app.post('/w/:id/compra/:sale/entrar', async (req, res) => {
    await slowDown(portalOf(res), req, saleOf(res).mac);
    res.json({ go: await enterWith(portalOf(res), saleOf(res), backTo(res, 'dentro')) });
  });

  app.post('/w/:id/meus-dados', rateLimitRedis({ windowSec: 3600, max: 30, keyPrefix: 'guest-request' }), async (req, res) => {
    res.status(201).json({ protocol: await createDataRequest(portalOf(res).id, req.body as Record<string, unknown>) });
  });

  app.use((_req, res) => { res.status(404).type('text').send('Página não encontrada.'); });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- four arguments make it an error handler
  app.use((err: Error & { status?: number }, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof PortalError || err instanceof CepLookupError) { res.status(err.status).json({ error: err.message }); return; }
    if (err.status && err.status < 500) { res.status(err.status).json({ error: 'Pedido inválido.' }); return; }
    // The path only: the rest of the address and the body are the guest's.
    console.error(`[guest-portal] ${logSafe(req.method)} ${logSafe(req.path)}: ${logSafe(err.message)}`);
    res.status(500).json({ error: 'Não foi possível agora. Tente de novo.' });
  });
  return app;
}

async function refuseSecondFree(portal: Portal, hash: string, mac: string | null): Promise<void> {
  const at = await nextFree(portal, hash, mac);
  if (!at) return;
  const minutes = Math.max(1, Math.ceil((at.getTime() - Date.now()) / 60_000));
  const wait = minutes < 60 ? `${minutes} min` : `${Math.ceil(minutes / 60)} h`;
  throw new PortalError(`Você já usou o acesso grátis. Ele volta em ${wait}.`, 409);
}
