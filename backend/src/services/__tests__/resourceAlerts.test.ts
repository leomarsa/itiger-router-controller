jest.mock('../../config/database', () => ({ query: jest.fn() }));
jest.mock('../AlertService', () => ({ alertService: { getRule: jest.fn(), dispatch: jest.fn() } }));
jest.mock('../latestMetrics', () => ({ latestResources: jest.fn() }));
import { checkResources } from '../resourceAlerts';
import { query } from '../../config/database';
import { alertService } from '../AlertService';
import { latestResources } from '../latestMetrics';

const dispatch = jest.mocked(alertService.dispatch);
const MIN = 60_000;
let start = 1_800_000_000_000;

function reading(at: number, cpu: number, mem = 10) {
  jest.mocked(latestResources).mockResolvedValue(new Map([['1', { cpu, memTotal: 100, memUsed: mem, time: new Date(at).toISOString() }]]));
}
beforeEach(async () => {
  jest.clearAllMocks();
  start += 86_400_000;
  jest.mocked(query).mockResolvedValue([{ id: 1, name: 'RB' }]);
  jest.mocked(alertService.getRule).mockImplementation(async (event_type) => ({ event_type, enabled: true, threshold: 80, cooldown_min: 30 }));
  reading(start, 0);
  await checkResources(start);
});

it('alerts once the level has held for five minutes', async () => {
  for (let i = 0; i <= 5; i++) {
    reading(start + i * MIN, i === 2 ? 85 : 95);
    await checkResources(start + i * MIN);
    expect(dispatch).toHaveBeenCalledTimes(i < 5 ? 0 : 1);
  }
  expect(dispatch).toHaveBeenCalledWith('high_cpu', 'RB CPU has been at 85% or more for 5 minutes (alert at 80%).', { deviceId: 1, deviceName: 'RB' });
});
it('starts over when the level drops in between', async () => {
  for (let i = 0; i <= 7; i++) {
    reading(start + i * MIN, i === 3 ? 20 : 95);
    await checkResources(start + i * MIN);
  }
  expect(dispatch).not.toHaveBeenCalled();
});
it('works out memory as a share of the total', async () => {
  for (let i = 0; i <= 5; i++) { reading(start + i * MIN, 5, 92); await checkResources(start + i * MIN); }
  expect(dispatch.mock.calls.map((c) => c[0])).toEqual(['high_memory']);
});
it('ignores an old reading, and does nothing while both rules are off', async () => {
  reading(start - 10 * MIN, 99);
  for (let i = 0; i <= 6; i++) await checkResources(start + i * MIN);
  jest.mocked(alertService.getRule).mockResolvedValue({ event_type: 'x', enabled: false, threshold: 80, cooldown_min: 30 });
  jest.mocked(latestResources).mockClear();
  await checkResources(start + 7 * MIN);
  expect(latestResources).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalled();
});
