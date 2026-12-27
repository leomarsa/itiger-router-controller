import type { Device } from '../types';

export interface PendingUpdate {
  id: number;
  name: string;
  items: { part: 'RouterOS' | 'RouterBOOT'; from?: string; to?: string }[];
}

/** The devices with a RouterOS or RouterBOOT update waiting, by name, each once. */
export function pendingUpdates(
  devices: Pick<Device, 'id' | 'name' | 'ros_version' | 'latest_ros_version' | 'firmware_update_available'
    | 'firmware_version' | 'upgrade_firmware_version' | 'routerboard_upgrade_available'>[],
): PendingUpdate[] {
  return devices
    .map((d) => {
      const items: PendingUpdate['items'] = [];
      if (d.firmware_update_available) {
        items.push({ part: 'RouterOS', from: d.ros_version || undefined, to: d.latest_ros_version || undefined });
      }
      if (d.routerboard_upgrade_available) {
        items.push({ part: 'RouterBOOT', from: d.firmware_version || undefined, to: d.upgrade_firmware_version || undefined });
      }
      return { id: d.id, name: d.name, items };
    })
    .filter((u) => u.items.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** What fits in the bell's badge. */
export const badgeText = (count: number) => (count > 99 ? '99+' : String(count));
