import { z } from 'zod';
import { LIMITS, parseDiagram, parseDiagramText, type Diagram } from './format.ts';
import { roleInfo } from './roles.ts';
import { evaluateRules, RULES_FORMAT, RULE_LIMITS, RULES_VERSION, ruleEntrySchema, type CheckResult, type RuleResult } from './rules.ts';
import { defaultsFor, parseScenario, simulate, type Scenario, type SimResult } from './sim.ts';

export const LAB_FORMAT = 'archboard-lab';
export const LAB_VERSION = 1;
export const LAB_BYTES = 512 * 1024;
export const LAB_LOCKS = ['capacity', 'latency', 'hitRate'] as const;

const id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'use 1–40 letters, digits, dashes or underscores');
const metrics = z.object({
  served: z.boolean().optional(),
  p95: z.number().min(1).max(600_000).optional(),
  errorRate: z.number().min(0).max(1).optional(),
  maxQueue: z.number().int().min(0).max(1_000_000_000).optional(),
}).strict().refine((expect) => Object.keys(expect).length > 0, 'set at least one metric');
const behaviorCheck = ruleEntrySchema.omit({ rule: true }).extend({ scenario: id, expect: metrics });
const labSchema = z.object({
  format: z.literal(LAB_FORMAT),
  version: z.literal(LAB_VERSION),
  id,
  title: z.string().trim().min(1).max(RULE_LIMITS.title),
  brief: z.string().max(5000),
  start: z.unknown(),
  budget: z.object({ instances: z.number().int().min(1).max(LIMITS.nodes * 1000) }).strict(),
  locked: z.array(z.enum(LAB_LOCKS)).max(LAB_LOCKS.length).default([...LAB_LOCKS]),
  scenarios: z.array(z.looseObject({ id })).min(1).max(8),
  checks: z.array(z.union([behaviorCheck, ruleEntrySchema])).min(1).max(RULE_LIMITS.rules),
}).strict();

type LabDefinition = z.infer<typeof labSchema>;
export type Lab = Omit<LabDefinition, 'start' | 'scenarios'> & {
  start: Diagram;
  scenarios: ({ id: string } & Scenario)[];
};
export type LabParse = { ok: true; lab: Lab } | { ok: false; errors: string[] };
export type LabCheckResult = CheckResult & { instances?: number };

export function parseLab(data: unknown): LabParse {
  const parsed = labSchema.safeParse(data);
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.slice(0, 20).map((issue) => `${issue.path.join('.')}: ${issue.message}`) };
  const { start, scenarios, ...fields } = parsed.data;
  const diagram = parseDiagram(start);
  if (!diagram.ok) return { ok: false, errors: diagram.errors.map((error) => `start: ${error}`) };
  const errors: string[] = [];
  const scenarioIds = new Set<string>();
  const validScenarios: Lab['scenarios'] = [];
  for (const { id: scenarioId, ...raw } of scenarios) {
    if (scenarioIds.has(scenarioId)) errors.push(`Scenario "${scenarioId}" is listed twice.`);
    scenarioIds.add(scenarioId);
    const scenario = parseScenario(raw, diagram.diagram);
    if (scenario.ok) validScenarios.push({ id: scenarioId, ...scenario.scenario });
    else errors.push(...scenario.errors.map((error) => `${scenarioId}: ${error}`));
  }
  const checkIds = new Set<string>();
  for (const check of fields.checks) {
    if (checkIds.has(check.id)) errors.push(`Check "${check.id}" is listed twice.`);
    checkIds.add(check.id);
    if ('scenario' in check && !scenarioIds.has(check.scenario)) errors.push(`Check "${check.id}" uses an unknown scenario.`);
  }
  if (new Set(fields.locked).size !== fields.locked.length) errors.push('Each locked field can be listed once.');
  return errors.length ? { ok: false, errors } : { ok: true, lab: { ...fields, start: diagram.diagram, scenarios: validScenarios } };
}

export function parseLabText(text: string): LabParse {
  if (new TextEncoder().encode(text).length > LAB_BYTES) return { ok: false, errors: ['Lab files may be up to 512 KiB.'] };
  let value: unknown;
  try { value = JSON.parse(text); } catch { return { ok: false, errors: ['This lab is not valid JSON.'] }; }
  return parseLab(value);
}

export function labScenario(lab: Lab, scenarioId: string): Scenario | undefined {
  const entry = lab.scenarios.find((scenario) => scenario.id === scenarioId);
  if (!entry) return undefined;
  const { id: _id, ...scenario } = entry;
  return scenario;
}

export function reservedInstances(diagram: Diagram) {
  return diagram.nodes.reduce((total, node) => {
    const defaults = defaultsFor(node.role);
    if (defaults.fn || roleInfo(node.role).category === 'client') return total;
    const scaling = node.sim?.autoscale;
    const instances = node.sim?.instances ?? defaults.instances;
    return total + (scaling && scaling.mode !== 'vertical' ? Math.max(instances, scaling.min, scaling.max)
      : scaling ? Math.max(1, instances) : instances);
  }, 0);
}

const adjustable = new Set(['instances', 'autoscale', ...LAB_LOCKS]);

/** The browser preview and the server apply the same constraints before simulation. */
export function validateLabDiagram(diagram: Diagram, lab: Lab): string[] {
  const issues: string[] = [];
  const count = reservedInstances(diagram);
  if (count > lab.budget.instances) issues.push(`Reserves ${count} instances. This lab allows ${lab.budget.instances}.`);
  for (const node of diagram.nodes) {
    const sim = node.sim;
    if (!sim) continue;
    const defaults = defaultsFor(node.role);
    for (const field of lab.locked) {
      const expected = field === 'hitRate' ? defaults.hitRate ?? 0 : defaults[field];
      if (sim[field] !== undefined && sim[field] !== expected) issues.push(`${node.label}: ${field} is locked to its role default.`);
    }
    if (Object.keys(sim).some((key) => !adjustable.has(key))) issues.push(`${node.label}: remove custom policies and resource settings for this lab.`);
    if (sim.autoscale && (defaults.fn || roleInfo(node.role).category === 'client')) issues.push(`${node.label}: this role manages its own scaling.`);
    if (sim.autoscale?.mode === 'vertical' && lab.locked.includes('capacity') && Math.max(sim.autoscale.min, sim.autoscale.max) > 1) {
      issues.push(`${node.label}: vertical scaling changes the locked capacity. Use horizontal scaling in this lab.`);
    }
  }
  for (const edge of diagram.edges) {
    if (edge.sim && Object.keys(edge.sim).length) issues.push(`${edge.label || edge.id}: remove custom connection settings for this lab.`);
  }
  return issues.slice(0, 20);
}

function behavior(check: z.infer<typeof behaviorCheck>, result: SimResult): RuleResult {
  const { summary } = result;
  const { expect, id: checkId, points } = check;
  if (!summary.offered) return { id: checkId, points, pass: false, message: 'This scenario offered no traffic.' };
  const observations: string[] = [];
  let pass = true;
  if (expect.served !== undefined) {
    pass &&= summary.usersServed === expect.served;
    observations.push(summary.usersServed ? 'Passed the scenario’s served-traffic target' : 'Missed the scenario’s served-traffic target');
  }
  if (expect.p95 !== undefined) {
    pass &&= summary.served > 0 && summary.p95 < expect.p95;
    observations.push(summary.served ? `estimated p95 ${summary.p95} ms (under ${expect.p95} ms required)` : 'no served requests for a latency estimate');
  }
  if (expect.errorRate !== undefined) {
    pass &&= summary.errorRate <= expect.errorRate;
    observations.push(`error rate ${(summary.errorRate * 100).toFixed(2)}% (limit ${expect.errorRate * 100}%)`);
  }
  if (expect.maxQueue !== undefined) {
    const peak = summary.maxQueue?.length ?? 0;
    pass &&= peak <= expect.maxQueue;
    observations.push(`peak backlog ${peak} (limit ${expect.maxQueue})`);
  }
  return { id: checkId, points, pass, message: observations.join(' · ') };
}

/** Runs from the lab's scenarios and seeds. Browser scores are previews of the same server calculation. */
export function evaluateLab(diagram: Diagram, lab: Lab): LabCheckResult {
  const max = lab.checks.reduce((total, check) => total + check.points, 0);
  const reserved = reservedInstances(diagram);
  const errors = validateLabDiagram(diagram, lab);
  if (errors.length) return { valid: false, results: [], score: 0, max, errors, instances: reserved };
  const structural = lab.checks.flatMap((check) => 'rule' in check ? [check] : []);
  const structure = new Map(evaluateRules(diagram, { format: RULES_FORMAT, version: RULES_VERSION, rules: structural }).results.map((row) => [row.id, row]));
  const byCheck = new Map<string, RuleResult>(structure);
  const functions = diagram.nodes.filter((node) => defaultsFor(node.role).fn);
  let instances = reserved;
  for (const { id: scenarioId, ...scenario } of lab.scenarios) {
    const run = simulate(diagram, scenario);
    if (!run.ok) return { valid: false, results: [], score: 0, max, errors: run.errors.map((error) => `${scenario.title}: ${error}`), instances };
    for (const tick of run.result.ticks) {
      const active = functions.reduce((sum, node) => sum + (tick.nodes[node.id]?.instances ?? 0), 0);
      instances = Math.max(instances, reserved + active);
    }
    if (instances > lab.budget.instances) {
      return { valid: false, results: [], score: 0, max, errors: [`${scenario.title}: peak instance use ${instances} exceeds the budget of ${lab.budget.instances}.`], instances };
    }
    for (const check of lab.checks) {
      if ('scenario' in check && check.scenario === scenarioId) byCheck.set(check.id, behavior(check, run.result));
    }
  }
  const results = lab.checks.map((check) => byCheck.get(check.id)!);
  return { valid: true, results, score: results.reduce((total, check) => total + (check.pass ? check.points : 0), 0), max, instances };
}

export function checkLab(diagram: unknown, data: unknown): { ok: true; result: LabCheckResult } | { ok: false; errors: string[] } {
  const lab = parseLab(data);
  if (!lab.ok) return lab;
  const parsed = typeof diagram === 'string' ? parseDiagramText(diagram) : parseDiagram(diagram);
  if (parsed.ok) return { ok: true, result: evaluateLab(parsed.diagram, lab.lab) };
  return { ok: true, result: { valid: false, results: [], score: 0, max: lab.lab.checks.reduce((sum, check) => sum + check.points, 0), errors: parsed.errors } };
}
