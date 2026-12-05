import { z } from 'zod';
import type { DNode } from './format.ts';
import { roleInfo } from './roles.ts';

export const resourceSchema = z.object({
  profile: z.string().min(1).max(60).optional(),
  useForCapacity: z.boolean().default(true),
  vcpus: z.number().positive().max(1024),
  ramGiB: z.number().positive().max(16384),
  cpuBaseline: z.number().min(1).max(100).optional(),
  cpuTarget: z.number().min(1).max(100),
  cpuMs: z.number().min(0.01).max(60_000),
  residentMiB: z.number().min(0).max(16_777_216),
  requestMiB: z.number().min(0.01).max(16_777_216),
  holdMs: z.number().min(0.01).max(600_000),
  burst: z.object({
    mode: z.enum(['standard', 'unlimited']),
    initialCredits: z.number().min(0).max(1e7),
    surplusUsdPerVcpuHour: z.number().min(0).max(1e6),
  }).strict().optional(),
}).strict();

export type ResourceCalibration = z.infer<typeof resourceSchema>;
export const hourlyPriceSchema = z.number().min(0).max(1_000_000);
export const monthlyCapSchema = z.number().min(0).max(1_000_000_000);
export const USAGE_LIMITS = { storageGiB: 1e9, storageUsdPerGiBMonth: 1e6, egressKiB: 1e9, egressUsdPerGiB: 1e6, egressAllowanceGiB: 1e9 } as const;
export const resourceUsageSchema = z.object({
  storageGiB: z.number().min(0).max(USAGE_LIMITS.storageGiB).optional(),
  storageUsdPerGiBMonth: z.number().min(0).max(USAGE_LIMITS.storageUsdPerGiBMonth).optional(),
  egressKiB: z.number().min(0).max(USAGE_LIMITS.egressKiB).optional(),
  egressUsdPerGiB: z.number().min(0).max(USAGE_LIMITS.egressUsdPerGiB).optional(),
  egressAllowanceGiB: z.number().min(0).max(USAGE_LIMITS.egressAllowanceGiB).optional(),
  egressTiers: z.array(z.object({
    nextGiB: z.number().positive().max(1e9),
    usdPerGiB: z.number().min(0).max(1e6),
  }).strict()).max(6).optional(),
}).strict();
export type ResourceUsage = z.infer<typeof resourceUsageSchema>;

export function supportsResourceCapacity(role: string) {
  const { category } = roleInfo(role);
  return (category === 'compute' && role !== 'function') || category === 'database' || role === 'custom';
}

export function supportsHourlyPrice(role: string) {
  return roleInfo(role).category !== 'client' && role !== 'function';
}

/** A per-instance estimate. Use CPU service time and the time request memory stays live, in milliseconds. */
export function calibrateResource(r: ResourceCalibration) {
  const cpuPercent = Math.min(r.cpuTarget, r.cpuBaseline ?? 100);
  const cpuRps = 1000 * r.vcpus * cpuPercent / 100 / r.cpuMs;
  const memorySlots = Math.max(0, Math.floor((r.ramGiB * 1024 - r.residentMiB) / r.requestMiB));
  const memoryRps = (1000 / r.holdMs) * memorySlots;
  const capacity = Math.min(cpuRps, memoryRps);
  return { capacity, cpuRps, memoryRps, cpuPercent, limitedBy: cpuRps <= memoryRps ? 'CPU' : 'memory' };
}

export function calibratedCapacity(node: DNode) {
  const resource = node.sim?.resource;
  return resource?.useForCapacity && supportsResourceCapacity(node.role) ? calibrateResource(resource).capacity : undefined;
}

export const MONTH_HOURS = 730;
const MONTH_SECONDS = MONTH_HOURS * 3600;
const KIB_PER_GIB = 1024 * 1024;

export function projectedUnitCost(hourlyUsd: number, monthlyUsdCap?: number, hours = MONTH_HOURS) {
  return Math.min(hourlyUsd * hours, monthlyUsdCap ?? Infinity);
}

interface Provisioned {
  instances: number;
  scaling?: { readonly mode: 'horizontal' | 'vertical'; readonly size: number; readonly warming: number };
}

/** A failed node remains provisioned. Horizontal units start incurring cost while warming. */
export function billableUnits({ instances, scaling }: Provisioned) {
  if (!scaling) return instances;
  return scaling.mode === 'vertical' ? instances * scaling.size : instances + scaling.warming;
}

export interface ResourceCost {
  runUsd: number;
  monthlyUsd: number;
  peakHourlyUsd: number;
  nodes: { node: string; unitHourlyUsd: number; monthlyUsdCap?: number; runUsd: number; monthlyUsd: number; peakUnits: number }[];
  unpriced: string[];
  usage?: {
    nodes: {
      node: string;
      storage?: { allocatedGiB: number; runUsd: number; monthlyUsd: number };
      egress?: { runGiB: number; monthlyGiB: number; runUsd: number; monthlyUsd: number };
      cpu?: { chargedVcpuHours: number; outstandingCredits: number; runUsd: number; monthlyUsd: number };
    }[];
    incomplete: { node: string; kind: 'storage' | 'egress' }[];
  };
}

type CostTick = { nodes: Record<string, Provisioned & { accepted?: number; cpu?: CpuCreditCostTick }> };

export interface CpuCreditCostTick {
  mode: 'standard' | 'unlimited';
  balance: number;
  outstanding: number;
  chargedVcpuHours: number;
  surplusVcpuHours: number;
  usdPerVcpuHour: number;
}

function usagePrices(usage: ResourceUsage) {
  const { storageGiB, storageUsdPerGiBMonth, egressKiB, egressUsdPerGiB } = usage;
  return {
    storage: storageGiB !== undefined && storageUsdPerGiBMonth !== undefined
      ? { allocatedGiB: storageGiB, monthlyUsd: storageGiB * storageUsdPerGiBMonth } : undefined,
    egress: egressKiB !== undefined && egressUsdPerGiB !== undefined
      ? { gibPerOperation: egressKiB / KIB_PER_GIB, usdPerGiB: egressUsdPerGiB, runGiB: 0,
        allowanceGiB: usage.egressAllowanceGiB ?? 0, tiers: usage.egressTiers ?? [] } : undefined,
  };
}

function transferCost(gib: number, egress: NonNullable<ReturnType<typeof usagePrices>['egress']>) {
  let remaining = Math.max(0, gib - egress.allowanceGiB);
  let cost = 0;
  for (const { nextGiB, usdPerGiB } of egress.tiers) {
    const used = Math.min(remaining, nextGiB);
    cost += used * usdPerGiB;
    remaining -= used;
  }
  return cost + remaining * egress.usdPerGiB;
}

/** Raw estimated rate for one second, expressed in USD/hour for playback. */
export function resourceHourlyAt(nodes: readonly DNode[], tick: CostTick) {
  let hourlyUsd = 0;
  for (const n of nodes) {
    const state = tick.nodes[n.id]!;
    const { hourlyUsd: unitHourly, usage } = n.sim ?? {};
    if (supportsHourlyPrice(n.role) && unitHourly !== undefined) hourlyUsd += billableUnits(state) * unitHourly;
    if (state.cpu) hourlyUsd += state.cpu.chargedVcpuHours * state.cpu.usdPerVcpuHour * 3600;
    if (!usage || roleInfo(n.role).category === 'client') continue;
    const { storage, egress } = usagePrices(usage);
    hourlyUsd += (storage?.monthlyUsd ?? 0) / MONTH_HOURS;
    if (egress) hourlyUsd += (state.accepted ?? 0) * egress.gibPerOperation * egress.usdPerGiB * 3600;
  }
  return hourlyUsd;
}

export function summarizeResourceCost(nodes: readonly DNode[], ticks: readonly CostTick[]): ResourceCost | undefined {
  const assets = nodes.filter((n) => roleInfo(n.role).category !== 'client');
  const priced = assets.flatMap((n) => {
    if (!supportsHourlyPrice(n.role) || n.sim?.hourlyUsd === undefined) return [];
    const monthlyUsdCap = n.sim.monthlyUsdCap;
    return [{ node: n.id, unitHourlyUsd: n.sim.hourlyUsd, monthlyUsdCap, peakUnits: 0, unitSeconds: 0,
      secondsByFleetSize: monthlyUsdCap === undefined ? undefined : new Map<number, number>() }];
  });
  const incomplete: NonNullable<ResourceCost['usage']>['incomplete'] = [];
  const usage = assets.flatMap((n) => {
    const inputs = n.sim?.usage;
    if (!inputs) return [];
    const { storage, egress } = usagePrices(inputs);
    if (!storage && (inputs.storageGiB !== undefined || inputs.storageUsdPerGiBMonth !== undefined)) incomplete.push({ node: n.id, kind: 'storage' });
    if (!egress && (inputs.egressKiB !== undefined || inputs.egressUsdPerGiB !== undefined || inputs.egressAllowanceGiB !== undefined || inputs.egressTiers?.length)) incomplete.push({ node: n.id, kind: 'egress' });
    return storage || egress ? [{ node: n.id, storage, egress }] : [];
  });
  const cpuCost = new Map(assets.filter((n) => ticks[0]?.nodes[n.id]?.cpu?.mode === 'unlimited')
    .map((n) => [n.id, { chargedVcpuHours: 0, outstandingCredits: 0, surplusVcpuHours: 0, usdPerVcpuHour: ticks[0]!.nodes[n.id]!.cpu!.usdPerVcpuHour }]));
  if (!priced.length && !usage.length && !incomplete.length && !cpuCost.size && !assets.some((n) => supportsResourceCapacity(n.role) && n.sim?.resource)) return undefined;
  const pricedIds = new Set(priced.map((p) => p.node));
  const storageHourlyUsd = usage.reduce((total, row) => total + (row.storage?.monthlyUsd ?? 0) / MONTH_HOURS, 0);
  let peakHourlyUsd = 0;
  for (const tick of ticks) {
    let hourlyUsd = storageHourlyUsd;
    for (const price of priced) {
      const units = billableUnits(tick.nodes[price.node]!);
      price.unitSeconds += units;
      price.peakUnits = Math.max(price.peakUnits, units);
      hourlyUsd += units * price.unitHourlyUsd;
      const sizes = price.secondsByFleetSize;
      if (sizes) sizes.set(units, (sizes.get(units) ?? 0) + 1);
    }
    for (const { node, egress } of usage) {
      if (!egress) continue;
      const gib = (tick.nodes[node]!.accepted ?? 0) * egress.gibPerOperation;
      egress.runGiB += gib;
      hourlyUsd += gib * egress.usdPerGiB * 3600;
    }
    for (const [id, total] of cpuCost) {
      const cpu = tick.nodes[id]!.cpu!;
      total.chargedVcpuHours += cpu.chargedVcpuHours;
      total.surplusVcpuHours += cpu.surplusVcpuHours;
      total.outstandingCredits = cpu.outstanding;
      hourlyUsd += cpu.chargedVcpuHours * cpu.usdPerVcpuHour * 3600;
    }
    peakHourlyUsd = Math.max(peakHourlyUsd, hourlyUsd);
  }
  const rows = priced.map(({ unitSeconds, secondsByFleetSize, monthlyUsdCap, ...price }) => {
    const runUsd = unitSeconds / 3600 * price.unitHourlyUsd;
    let monthlyUsd = ticks.length ? projectedUnitCost(price.unitHourlyUsd, undefined, unitSeconds / ticks.length * MONTH_HOURS) : 0;
    if (secondsByFleetSize) {
      // Reuse lower-numbered slots as the fleet scales. Slots at the same active duration share one cap calculation.
      const sizes = [...secondsByFleetSize].sort(([a], [b]) => b - a);
      let activeSeconds = 0;
      monthlyUsd = 0;
      for (const [i, [units, seconds]] of sizes.entries()) {
        activeSeconds += seconds;
        const slots = units - (sizes[i + 1]?.[0] ?? 0);
        monthlyUsd += slots * projectedUnitCost(price.unitHourlyUsd, monthlyUsdCap, activeSeconds / ticks.length * MONTH_HOURS);
      }
    }
    return { ...price, ...(monthlyUsdCap === undefined ? {} : { monthlyUsdCap }), runUsd, monthlyUsd };
  });
  const usageRows: NonNullable<ResourceCost['usage']>['nodes'] = usage.map(({ node, storage, egress }) => {
    const monthlyGiB = ticks.length ? (egress?.runGiB ?? 0) * MONTH_SECONDS / ticks.length : 0;
    const monthlyUsd = egress ? transferCost(monthlyGiB, egress) : 0;
    const runUsd = !egress ? 0 : egress.allowanceGiB || egress.tiers.length ? monthlyUsd * ticks.length / MONTH_SECONDS : egress.runGiB * egress.usdPerGiB;
    return {
      node,
      ...(storage ? { storage: { ...storage, runUsd: storage.monthlyUsd * ticks.length / MONTH_SECONDS } } : {}),
      ...(egress ? { egress: { runGiB: egress.runGiB, monthlyGiB, runUsd, monthlyUsd } } : {}),
    };
  });
  for (const [node, total] of cpuCost) {
    const cpu = {
      chargedVcpuHours: total.chargedVcpuHours,
      outstandingCredits: total.outstandingCredits,
      runUsd: total.chargedVcpuHours * total.usdPerVcpuHour,
      monthlyUsd: Math.max(0, total.surplusVcpuHours) * MONTH_SECONDS / ticks.length * total.usdPerVcpuHour,
    };
    const row = usageRows.find((row) => row.node === node);
    if (row) row.cpu = cpu; else usageRows.push({ node, cpu });
  }
  return {
    runUsd: rows.reduce((total, row) => total + row.runUsd, 0)
      + usageRows.reduce((total, row) => total + (row.storage?.runUsd ?? 0) + (row.egress?.runUsd ?? 0) + (row.cpu?.runUsd ?? 0), 0),
    monthlyUsd: rows.reduce((total, row) => total + row.monthlyUsd, 0)
      + usageRows.reduce((total, row) => total + (row.storage?.monthlyUsd ?? 0) + (row.egress?.monthlyUsd ?? 0) + (row.cpu?.monthlyUsd ?? 0), 0),
    peakHourlyUsd,
    nodes: rows,
    unpriced: assets.filter((n) => !pricedIds.has(n.id)).map((n) => n.id),
    ...(usageRows.length || incomplete.length ? { usage: { nodes: usageRows, incomplete } } : {}),
  };
}
