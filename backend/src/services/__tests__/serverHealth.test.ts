import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { cpuPercent, parseCpuTimes, parseMemory, readTemperatures } from '../serverHealth';

describe('server health', () => {
  it('counts the work between two readings, without idle, disk wait or guest time', () => {
    const before = parseCpuTimes('cpu  100 0 100 700 100 0 0 0 50 0\ncpu0 1 1 1 1')!;
    const after = parseCpuTimes('cpu  130 0 120 1100 150 0 0 0 80 0\ncpu0 1 1 1 1')!;
    expect(before).toEqual({ busy: 200, total: 1000 });
    expect(cpuPercent(before, after)).toBeCloseTo(10);
    expect(cpuPercent(after, after)).toBeNull();
    expect(parseCpuTimes('')).toBeNull();
  });

  it('does not count reclaimable cache as memory in use', () => {
    expect(parseMemory('MemTotal:        4000 kB\nMemFree:          200 kB\nMemAvailable:    3000 kB\n')).toEqual({ used: 1000 * 1024, total: 4000 * 1024 });
    expect(parseMemory('')).toBeNull();
  });

  describe('temperatures', () => {
    let sys: string;
    const put = (path: string, value: string) => { mkdirSync(join(sys, path, '..'), { recursive: true }); writeFileSync(join(sys, path), `${value}\n`); };
    beforeEach(() => { sys = mkdtempSync(join(tmpdir(), 'mtm-sys-')); });
    afterEach(() => rmSync(sys, { recursive: true, force: true }));

    it('takes the hottest core and leaves drives and dead sensors out', async () => {
      put('class/hwmon/hwmon0/name', 'coretemp'); put('class/hwmon/hwmon0/temp2_input', '51000'); put('class/hwmon/hwmon0/temp3_input', '54000');
      put('class/hwmon/hwmon1/name', 'nvme'); put('class/hwmon/hwmon1/temp1_input', '70000');
      put('class/thermal/thermal_zone0/type', 'acpitz'); put('class/thermal/thermal_zone0/temp', '0');
      expect(await readTemperatures(sys)).toEqual([{ sensor: 'cpu_temperature', value: 54 }]);
    });

    it('is empty on a machine without sensors', async () => {
      expect(await readTemperatures(sys)).toEqual([]);
    });
  });
});
