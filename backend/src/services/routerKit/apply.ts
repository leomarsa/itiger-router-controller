import type { DeviceCollector } from '../mikrotik/DeviceCollector';
import { applySteps } from '../changeGuard/partialApply';
import { BRIDGE, HOTSPOT, TAG, dnsRules, guestPool, guestsBeforeFastTrack, planKit, type KitOptions, type KitPlan } from './plan';

/** Why the router was left alone. The panel has the words for each problem. */
export class KitError extends Error {
  constructor(readonly plan: KitPlan) { super('A RB mudou desde a conferência, ou alguma opção não serve. Confira de novo.'); }
}

/**
 * Configure the router. It is read again first, so a plan made minutes ago is
 * never applied to a router that changed. Runs inside Change Guard: if the
 * panel loses the router, the router restores itself.
 */
export async function applyKit(c: DeviceCollector, managed: string, options: KitOptions): Promise<KitPlan> {
  const inv = await c.getKitInventory(managed);
  const plan = planKit(inv, options);
  if (plan.problems.length > 0) throw new KitError(plan);
  const { gateway, rate, ports } = plan.options;

  // A failure half-way leaves the restore point armed: a router half configured is worse than none.
  await applySteps(plan.steps, async (step) => {
    switch (step.code) {
      case 'bridge':
        await c.bridgeForGuests(BRIDGE, ports, `${TAG}visitantes`);
        break;
      case 'hotspot':
        await c.setupGuestNetwork({
          name: HOTSPOT, interfaceName: BRIDGE, gatewayCidr: gateway, poolRange: guestPool(gateway).range,
          rateLimit: rate || undefined, isolate: true, masquerade: true,
        });
        break;
      case 'dns':
        // Closed to everyone else before it opens. What the provider gave by DHCP is kept.
        for (const rule of dnsRules()) await c.addFirewallRule(rule);
        await c.answerDns(inv.dns['servers'] || inv.dns['dynamic-servers'] ? null : '1.1.1.1,8.8.8.8');
        break;
      case 'fasttrack':
        for (const rule of guestsBeforeFastTrack()) await c.addFirewallRule({ ...rule, 'place-before': step.before });
        break;
      default: // Nothing to write, or done with the hotspot.
    }
  }, { wrote: true });
  return plan;
}
