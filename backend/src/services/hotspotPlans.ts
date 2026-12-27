import { query, queryOne, transaction } from '../config/database';

/**
 * What guests can buy. A purchase copies the plan as it was at that moment,
 * so changing or deleting one here never touches what was already sold.
 */
export interface Plan {
  id: number; name: string; price_cents: number; minutes: number;
  /**
   * How the minutes count. Null: without a pause from the first login. A number:
   * only while online, and they must be used within this long of the first login.
   */
  use_within_minutes: number | null;
  /** Mbps; null leaves the router's own limit. */
  down_mbps: number | null; up_mbps: number | null;
  /** How many of the buyer's devices may be online at once. */
  max_devices: number;
  active: boolean; all_routers: boolean; device_ids: number[];
}

/** The message is shown to the person as it is. */
export class PlanError extends Error {}

const SELECT = `SELECT p.id, p.name, p.price_cents, p.minutes, p.use_within_minutes, p.down_mbps, p.up_mbps, p.max_devices, p.active, p.all_routers,
    COALESCE((SELECT array_agg(r.device_id ORDER BY r.device_id) FROM hotspot_plan_routers r WHERE r.plan_id = p.id), '{}') AS device_ids
  FROM hotspot_plans p`;

export const listPlans = (): Promise<Plan[]> => query<Plan>(`${SELECT} ORDER BY p.position, p.id`);

function whole(value: unknown, min: number, max: number, message: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new PlanError(message);
  return value;
}

function parse(body: Record<string, unknown>): Omit<Plan, 'id'> {
  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
  if (name.length < 2 || name.length > 40) throw new PlanError('Dê um nome de 2 a 40 caracteres ao plano.');
  const speed = (v: unknown) => (v === null || v === undefined ? null : whole(v, 1, 1000, 'A velocidade vai de 1 a 1000 Mbps, em números inteiros.'));
  if (typeof body.active !== 'boolean' || typeof body.all_routers !== 'boolean') throw new PlanError('Preencha todos os dados do plano.');
  const ids = Array.isArray(body.device_ids) ? [...new Set(body.device_ids as unknown[])] : [];
  if (ids.length > 1000 || !ids.every((id) => Number.isInteger(id) && (id as number) > 0 && (id as number) < 2 ** 31)) throw new PlanError('Escolha os roteadores na lista.');
  if (!body.all_routers && ids.length === 0) throw new PlanError('Escolha ao menos um roteador, ou venda em todos.');
  const down = speed(body.down_mbps);
  const up = speed(body.up_mbps);
  if ((down === null) !== (up === null)) throw new PlanError('Informe as duas velocidades, ou deixe as duas em branco.');
  const minutes = whole(body.minutes, 5, 366 * 1440, 'A duração vai de 5 minutos a 366 dias.');
  const within = body.use_within_minutes === null || body.use_within_minutes === undefined ? null
    : whole(body.use_within_minutes, minutes, 366 * 1440, 'O prazo para usar não pode ser menor que a duração do plano, nem maior que 366 dias.');
  return {
    name, active: body.active, all_routers: body.all_routers, device_ids: body.all_routers ? [] : ids as number[], down_mbps: down, up_mbps: up,
    price_cents: whole(body.price_cents, 1, 1_000_000, 'O valor vai de R$ 0,01 a R$ 10.000,00.'),
    minutes, use_within_minutes: within,
    max_devices: whole(body.max_devices, 1, 10, 'O plano vale para 1 a 10 aparelhos.'),
  };
}

/** A first table to start from, in the order guests see it; only the event one starts off. */
const STARTER = ([
  ['Uma hora', 300, 60, 1440, 10, 5, 1, true], ['Um dia', 800, 1440, null, 20, 10, 1, true],
  ['Uma semana', 2990, 10_080, null, 20, 10, 2, true], ['Evento, dois dias', 1500, 2880, null, null, null, 1, false],
] as const).map(([name, price_cents, minutes, use_within_minutes, down_mbps, up_mbps, max_devices, active]) =>
  ({ name, price_cents, minutes, use_within_minutes, down_mbps, up_mbps, max_devices, active, all_routers: true }));

/** Only on an empty list: never beside, or over, somebody's own prices. */
export async function createStarterPlans(): Promise<Plan[]> {
  if (await queryOne(`SELECT 1 FROM hotspot_plans`)) throw new PlanError('Já existem planos cadastrados.');
  for (const plan of STARTER) await savePlan(plan, null);
  return listPlans();
}

/** Null when there is no such plan to change. */
export async function savePlan(body: Record<string, unknown>, id: number | null): Promise<Plan | null> {
  const p = parse(body);
  if (await queryOne(`SELECT 1 FROM hotspot_plans WHERE LOWER(name) = LOWER($1) AND id IS DISTINCT FROM $2::int`, [p.name, id])) {
    throw new PlanError('Já existe um plano com esse nome.');
  }
  const values = [p.name, p.price_cents, p.minutes, p.down_mbps, p.up_mbps, p.max_devices, p.active, p.all_routers, p.use_within_minutes];
  const saved = await transaction(async (client) => {
    const { rows } = id === null
      ? await client.query<{ id: number }>(
        `INSERT INTO hotspot_plans (name, price_cents, minutes, down_mbps, up_mbps, max_devices, active, all_routers, use_within_minutes, position)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, (SELECT COALESCE(MAX(position), 0) + 1 FROM hotspot_plans)) RETURNING id`, values)
      : await client.query<{ id: number }>(
        `UPDATE hotspot_plans SET name = $1, price_cents = $2, minutes = $3, down_mbps = $4, up_mbps = $5, max_devices = $6,
                active = $7, all_routers = $8, use_within_minutes = $9, updated_at = NOW() WHERE id = $10 RETURNING id`, [...values, id]);
    const plan = rows[0]?.id;
    if (plan === undefined) return null;
    await client.query(`DELETE FROM hotspot_plan_routers WHERE plan_id = $1`, [plan]);
    const added = await client.query(
      `INSERT INTO hotspot_plan_routers (plan_id, device_id) SELECT $1, id FROM devices WHERE id = ANY($2::int[]) AND hotspot_enabled`, [plan, p.device_ids]);
    if (added.rowCount !== p.device_ids.length) throw new PlanError('Um dos roteadores não está mais liberado para o Wi-Fi de visitantes. Escolha de novo.');
    return plan;
  });
  return saved === null ? null : queryOne<Plan>(`${SELECT} WHERE p.id = $1`, [saved]);
}

export const removePlan = async (id: number): Promise<boolean> =>
  (await query(`DELETE FROM hotspot_plans WHERE id = $1 RETURNING id`, [id])).length > 0;

/** The order guests see them in. */
export async function orderPlans(ids: unknown): Promise<Plan[]> {
  if (!Array.isArray(ids) || ids.length > 1000 || !ids.every((id) => Number.isInteger(id) && id > 0 && id < 2 ** 31)) throw new PlanError('Atualize a página e tente de novo.');
  await query(`UPDATE hotspot_plans p SET position = o.n FROM unnest($1::int[]) WITH ORDINALITY AS o(id, n) WHERE p.id = o.id`, [ids]);
  return listPlans();
}
