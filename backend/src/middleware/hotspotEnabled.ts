import type { NextFunction, Request, Response } from 'express';
import { queryOne } from '../config/database';
import { deviceIdQuery } from '../utils/siteAccess';

/**
 * Guest Wi-Fi only touches devices marked for it in their registration, so a
 * production router can't be set up as a hotspot by picking the wrong name.
 * Mount it after deviceSiteAccess, which answers for what the account may see.
 */
export async function hotspotEnabled(req: Request, res: Response, next: NextFunction): Promise<void> {
  const id = deviceIdQuery(req);
  if (!id) { next(); return; }
  const device = await queryOne<{ hotspot_enabled: boolean }>(`SELECT hotspot_enabled FROM devices WHERE id = $1`, [id]);
  if (device && !device.hotspot_enabled) {
    res.status(403).json({ error: 'Este equipamento não está liberado para o Wi-Fi de visitantes. Ligue a opção Hotspot no cadastro dele, em Equipamentos.', code: 'hotspot_off' });
    return;
  }
  next();
}
