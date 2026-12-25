import { queryOne } from '../config/database';
import { DEFAULT_TEMP_LIMIT_C } from '../utils/deviceHealth';
import { deviceVitals, type DeviceVitals } from './latestMetrics';

interface Identity { ros_version: string | null; firmware_version: string | null; status: string; boot_at: string | null }
export interface DeviceHealthNow extends Identity, DeviceVitals {
  temperature_limit: number;
  /** False when the health was read and had no temperature in it: this model has no sensor. */
  has_sensor: boolean | null;
}

/**
 * A device's CPU, memory, uptime, temperature and supply voltage, from what
 * the polls stored. Null when there is no such device; throws if InfluxDB
 * cannot be read.
 */
export async function deviceHealthNow(id: number): Promise<DeviceHealthNow | null> {
  const device = await queryOne<Identity & { checked_recently: boolean; temperature_limit: unknown }>(
    `SELECT ros_version, firmware_version, status, boot_at,
            COALESCE(health_checked_at > NOW() - INTERVAL '1 hour', FALSE) AS checked_recently,
            (SELECT value FROM app_settings WHERE key = 'health_temp_limit_c') AS temperature_limit
       FROM devices WHERE id = $1`, [id]);
  if (!device) return null;
  const vitals = await deviceVitals(id);
  const { checked_recently: checked, temperature_limit: limit, ...rest } = device;
  return {
    ...rest, ...vitals,
    temperature_limit: Number(limit) || DEFAULT_TEMP_LIMIT_C,
    has_sensor: vitals.temperatures.length > 0 ? true : checked ? false : null,
  };
}
