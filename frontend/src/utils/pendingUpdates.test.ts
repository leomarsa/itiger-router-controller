import { describe, expect, it } from 'vitest';
import { badgeText, pendingUpdates } from './pendingUpdates';

describe('pendingUpdates', () => {
  it('leaves out devices that are up to date', () => {
    expect(pendingUpdates([{ id: 1, name: 'a', ros_version: '7.20', latest_ros_version: '7.20', firmware_update_available: false }])).toEqual([]);
  });

  it('lists a device once with both of its updates, in name order', () => {
    expect(pendingUpdates([
      { id: 1, name: 'rb-10', firmware_version: '7.18', upgrade_firmware_version: '7.20', routerboard_upgrade_available: true },
      { id: 2, name: 'rb-2', ros_version: '7.18', latest_ros_version: '7.20', firmware_update_available: true,
        firmware_version: '7.16', upgrade_firmware_version: '7.18', routerboard_upgrade_available: true },
    ])).toEqual([
      { id: 2, name: 'rb-2', items: [{ part: 'RouterOS', from: '7.18', to: '7.20' }, { part: 'RouterBOOT', from: '7.16', to: '7.18' }] },
      { id: 1, name: 'rb-10', items: [{ part: 'RouterBOOT', from: '7.18', to: '7.20' }] },
    ]);
  });

  it('keeps an update whose versions are not known', () => {
    expect(pendingUpdates([{ id: 1, name: 'a', latest_ros_version: '', firmware_update_available: true }])[0].items)
      .toEqual([{ part: 'RouterOS', from: undefined, to: undefined }]);
  });
});

it('caps the badge at 99+', () => {
  expect([badgeText(1), badgeText(99), badgeText(100)]).toEqual(['1', '99', '99+']);
});
