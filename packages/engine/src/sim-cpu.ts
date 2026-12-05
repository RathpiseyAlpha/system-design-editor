import { calibrateResource, type CpuCreditCostTick, type ResourceCalibration } from './resources.ts';

const CREDIT_MS = 60_000;
const MAX_EARN_MINUTES = 24 * 60;

export function cpuPlan(resource?: ResourceCalibration) {
  if (!resource?.useForCapacity || !resource.burst || resource.cpuBaseline === undefined) return undefined;
  const baselineMs = resource.vcpus * resource.cpuBaseline * 10;
  const maxCredits = baselineMs / 1000 * MAX_EARN_MINUTES;
  return {
    mode: resource.burst.mode, cpuMs: resource.cpuMs, baselineMs, maxCredits,
    peakRps: calibrateResource({ ...resource, cpuBaseline: undefined }).capacity,
    initialCredits: Math.min(resource.burst.initialCredits, maxCredits), usdPerVcpuHour: resource.burst.surplusUsdPerVcpuHour,
  };
}

export type CpuPlan = NonNullable<ReturnType<typeof cpuPlan>>;
export interface CpuLedger { units: number; credits: number }

/** Fleet-average budget. A removed unit takes its share of the balance, including surplus debt. */
export function resizeCpu(plan: CpuPlan, ledger: CpuLedger, units: number) {
  const before = ledger.credits;
  const removed = units < ledger.units;
  if (units > ledger.units) ledger.credits += (units - ledger.units) * plan.initialCredits;
  else if (units < ledger.units) ledger.credits *= units / ledger.units;
  ledger.units = units;
  return plan.mode === 'unlimited' && removed && before < 0 ? Math.max(0, ledger.credits - before) / 60 : 0;
}

export function burstCapacity(plan: CpuPlan, ledger: CpuLedger) {
  const peak = plan.peakRps * ledger.units;
  if (plan.mode === 'unlimited') return peak;
  return Math.min(peak, (plan.baselineMs * ledger.units + Math.max(0, ledger.credits) * CREDIT_MS) / plan.cpuMs);
}

/** Credits are vCPU-minutes. Positive and negative balances use the earnings cap. */
export function settleCpu(plan: CpuPlan, ledger: CpuLedger, accepted: number, usable: boolean, charged: number): CpuCreditCostTick {
  const net = usable ? (plan.baselineMs * ledger.units - accepted * plan.cpuMs) / CREDIT_MS : 0;
  const cap = plan.maxCredits * ledger.units;
  const floor = plan.mode === 'unlimited' ? -cap : 0;
  const balance = ledger.credits + net;
  if (plan.mode === 'unlimited') charged += Math.max(0, floor - balance) / 60;
  ledger.credits = Math.max(floor, Math.min(cap, balance));
  return {
    mode: plan.mode, balance: Math.max(0, ledger.credits), outstanding: Math.max(0, -ledger.credits),
    chargedVcpuHours: charged, surplusVcpuHours: -net / 60, usdPerVcpuHour: plan.usdPerVcpuHour,
  };
}
