import { useState } from 'react';
import { calibrateResource, MONTH_HOURS, projectedUnitCost, resourceHourlyAt, supportsResourceCapacity, USAGE_LIMITS,
  type CpuCreditCostTick, type DNode, type Diagram, type NodeSim, type ResourceCalibration, type ResourceCost, type ResourceUsage, type Tick } from '@archboard/engine';
import { instanceFamilies, instanceProfile } from '../catalog/instanceProfiles.ts';

const workloads = [
  { label: 'Light API', cpuMs: 1, residentMiB: 192, requestMiB: 0.5, holdMs: 20 },
  { label: 'Typical API', cpuMs: 4, residentMiB: 256, requestMiB: 1, holdMs: 50 },
  { label: 'CPU-heavy service', cpuMs: 25, residentMiB: 512, requestMiB: 4, holdMs: 150 },
];
const workloadKeys = ['cpuMs', 'residentMiB', 'requestMiB', 'holdMs'] as const;
export const firstResource: ResourceCalibration = {
  useForCapacity: true, vcpus: 2, ramGiB: 2, cpuTarget: 70, cpuMs: 4, residentMiB: 256, requestMiB: 1, holdMs: 50,
};
const rate = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
export function usd(n: number, digits = 2) {
  const amount = Math.abs(n);
  const precision = amount > 0 && amount < 10 ** -digits ? Math.min(8, Math.ceil(-Math.log10(amount))) : digits;
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: Math.max(digits, precision) });
}

function ResourceNumber({ label, value, min, max, onUpdate }: {
  label: string; value?: number; min: number; max: number; onUpdate: (value: number | undefined) => void;
}) {
  const [draft, setDraft] = useState<string>();
  const raw = draft ?? value ?? '';
  const valid = raw === '' ? value === undefined : Number(raw) >= min && Number(raw) <= max;
  return <label className="field">
    <span>{label}</span>
    <input className="input" type="number" min={min} max={max} step="any" value={raw} aria-invalid={!valid || undefined}
      onChange={(event) => {
        const next = event.target.value, number = Number(next);
        setDraft(next);
        if (next === '' && min === 0) onUpdate(undefined);
        else if (next !== '' && Number.isFinite(number) && number >= min && number <= max) onUpdate(number);
      }}
      onBlur={() => setDraft(undefined)} />
  </label>;
}

export function ResourceControls({ node, change, cpu }: {
  node: DNode; change: (patch: Partial<NodeSim>, field: string) => void; cpu?: CpuCreditCostTick;
}) {
  const settings = node.sim ?? {}, supported = supportsResourceCapacity(node.role);
  const resource = supported ? settings.resource : undefined;
  const estimate = resource && calibrateResource(resource);
  const profile = instanceProfile(resource?.profile);
  const workload = resource && workloads.find((w) => workloadKeys.every((key) => w[key] === resource[key]));
  const setResource = (patch: Partial<ResourceCalibration>, field: string) =>
    change({ resource: { ...(resource ?? firstResource), ...patch } }, field);
  const number = (key: keyof Pick<ResourceCalibration, 'vcpus' | 'ramGiB' | 'cpuTarget' | typeof workloadKeys[number]>,
    label: string, min: number, max: number) => (
    <ResourceNumber label={label} min={min} max={max} value={resource?.[key]}
      onUpdate={(value) => { if (value !== undefined) setResource({ [key]: value }, key); }} />
  );
  return <details className="resource-settings">
    <summary>Resource calibration{estimate && resource?.useForCapacity ? <span>{rate(estimate.capacity)} req/s each</span> : null}</summary>
    <div className="resource-fields">
      {supported && <>
        <label className="field">
          <span>Instance type</span>
          <select className="input select" value={resource?.profile ?? (resource ? 'custom' : '')} onChange={(event) => {
            const id = event.target.value;
            if (!id) { change({ resource: undefined }, 'profile'); return; }
            const next = instanceProfile(id);
            const current = resource ?? firstResource;
            if (!next) {
              change({
                resource: { ...current, profile: undefined, cpuBaseline: undefined, burst: undefined, useForCapacity: true },
                ...(profile && settings.hourlyUsd === profile.hourlyUsd ? { hourlyUsd: undefined } : {}),
                ...(profile && settings.monthlyUsdCap === profile.monthlyUsdCap ? { monthlyUsdCap: undefined } : {}),
              }, 'profile');
              return;
            }
            const { vcpus, ramGiB, cpuBaseline, hourlyUsd, monthlyUsdCap } = next;
            change({ resource: { ...current, vcpus, ramGiB, cpuBaseline, burst: cpuBaseline === undefined ? undefined : current.burst, profile: id, useForCapacity: true }, hourlyUsd, monthlyUsdCap }, 'profile');
          }}>
            <option value="">No hardware specified</option>
            <option value="custom">Custom instance</option>
            {resource?.profile && !profile && <option value={resource.profile}>{resource.profile}</option>}
            {instanceFamilies.map(({ name, profiles }) => <optgroup key={name} label={name}>
              {profiles.map((item) => <option key={item.id} value={item.id}>{item.label ?? item.id}</option>)}
            </optgroup>)}
          </select>
        </label>
        {profile && resource && <p className="note">
          {profile.group} · {resource.vcpus} vCPU · {resource.ramGiB} GiB RAM
          {resource.cpuBaseline !== undefined && ` · ${resource.cpuBaseline}% sustained CPU baseline`}
        </p>}
        {profile?.sharedCpu && <p className="note">Shared CPU performance varies. Calibrate with measurements from your workload.</p>}
        {resource && !profile && <div className="cap-grid">
          {number('vcpus', 'vCPU', 0.01, 1024)}
          {number('ramGiB', 'RAM (GiB)', 0.01, 16384)}
        </div>}
        {resource && estimate && <>
          <label className="scn-option resource-use">
            <input type="checkbox" checked={resource.useForCapacity} onChange={(e) => setResource({ useForCapacity: e.target.checked }, 'useForCapacity')} />
            Use estimate in this simulation
          </label>
          <div className="tile resource-estimate" aria-live="polite">
            <small>Estimated sustained capacity per instance</small>
            <b>{rate(estimate.capacity)} req/s</b>
            <span>{estimate.capacity === 0 ? 'Available RAM cannot fit a request' : `Limited by ${estimate.limitedBy} · ${estimate.cpuPercent}% CPU budget`}</span>
          </div>
        </>}
      </>}
      <ResourceNumber key={`hourly-${resource?.profile ?? ''}`} label="Price per unit-hour (USD)" min={0} max={1_000_000} value={settings.hourlyUsd}
        onUpdate={(value) => change({ hourlyUsd: value }, 'hourlyUsd')} />
      {(settings.hourlyUsd !== undefined || settings.monthlyUsdCap !== undefined) && <ResourceNumber
        key={`cap-${resource?.profile ?? ''}`} label="Monthly cap per unit (USD)" min={0} max={1_000_000_000} value={settings.monthlyUsdCap}
        onUpdate={(value) => change({ monthlyUsdCap: value }, 'monthlyUsdCap')} />}
      {profile && <p className="note">
        {profile.basis} · <a href={profile.source} target="_blank" rel="noreferrer">Pricing reference</a>
      </p>}
      {settings.hourlyUsd !== undefined && <p className="note">{usd(projectedUnitCost(settings.hourlyUsd, settings.monthlyUsdCap))} per unit for {MONTH_HOURS} hours.</p>}
      {resource && <>
        <label className="field">
          <span>Workload assumptions</span>
          <select className="input select" value={workload?.label ?? ''} onChange={(event) => {
            const preset = workloads.find((w) => w.label === event.target.value);
            if (!preset) return;
            const { cpuMs, residentMiB, requestMiB, holdMs } = preset;
            setResource({ cpuMs, residentMiB, requestMiB, holdMs }, 'workload');
          }}>
            <option value="" disabled>Custom measurements</option>
            {workloads.map(({ label }) => <option key={label}>{label}</option>)}
          </select>
        </label>
        <details className="resource-workload">
          <summary>Edit workload inputs</summary>
          <p className="note">Starter values are assumptions. Use CPU time and memory measured on this instance.</p>
          <div className="cap-grid">
            {number('cpuMs', 'CPU ms per request', 0.01, 60_000)}
            {number('holdMs', 'Time in flight (ms)', 0.01, 600_000)}
            {number('residentMiB', 'Reserved RAM (MiB)', 0, 16_777_216)}
            {number('requestMiB', 'MiB per request', 0.01, 16_777_216)}
            {number('cpuTarget', 'CPU target (%)', 1, 100)}
          </div>
        </details>
        {resource.cpuBaseline !== undefined && <details className="resource-workload cpu-credit-settings">
          <summary>CPU credits</summary>
          <label className="field">Burst policy
            <select className="input select" value={resource.burst?.mode ?? ''} onChange={(e) => {
              const mode = e.target.value;
              setResource({ burst: mode === 'standard' || mode === 'unlimited'
                ? { initialCredits: 0, surplusUsdPerVcpuHour: 0.05, ...resource.burst, mode } : undefined }, 'burst');
            }}>
              <option value="">Sustained baseline</option><option value="standard">Standard credits</option><option value="unlimited">Unlimited with surplus charges</option>
            </select>
          </label>
          {resource.burst && <>
            <ResourceNumber label="Initial credits per unit" value={resource.burst.initialCredits} min={0} max={1e7}
              onUpdate={(value) => setResource({ burst: { ...resource.burst!, initialCredits: value ?? 0 } }, 'startCredits')} />
            {resource.burst.mode === 'unlimited' && <ResourceNumber label="Surplus price (USD per vCPU-hour)"
              value={resource.burst.surplusUsdPerVcpuHour} min={0} max={1e6}
              onUpdate={(value) => setResource({ burst: { ...resource.burst!, surplusUsdPerVcpuHour: value ?? 0 } }, 'creditPrice')} />}
            <p className="note">Burst ceiling {rate(calibrateResource({ ...resource, cpuBaseline: undefined }).capacity)} req/s per unit at the configured CPU target.</p>
            {cpu && <p className="note">{rate(cpu.balance)} earned credits · {rate(cpu.outstanding)} surplus credits outstanding at this second.</p>}
            {resource.burst.mode === 'unlimited' && <p className="note"><a href="https://aws.amazon.com/ec2/pricing/on-demand/" target="_blank" rel="noreferrer">AWS surplus-rate reference</a>. The monthly estimate repeats the run's CPU usage.</p>}
          </>}
        </details>}
      </>}
    </div>
  </details>;
}

export function ResourceCosts({ cost, diagram, tick }: { cost: ResourceCost; diagram: Diagram; tick: Tick }) {
  const nodes = new Map(diagram.nodes.map((node) => [node.id, node]));
  const at = resourceHourlyAt(diagram.nodes, tick);
  const usage = cost.usage;
  const hasEstimate = cost.nodes.length > 0 || !!usage?.nodes.length;
  return <details className="scn scn-details resource-cost">
    <summary>Resource cost{hasEstimate && <span>{usd(cost.monthlyUsd)} / mo</span>}</summary>
    {hasEstimate ? <>
      <dl className="resource-cost-totals">
        <dt>At this second</dt><dd>{usd(at, 4)} / hr</dd>
        <dt>Peak hourly cost</dt><dd>{usd(cost.peakHourlyUsd, 4)} / hr</dd>
        <dt>Cost for this run</dt><dd>{usd(cost.runUsd, 6)}</dd>
        <dt>{MONTH_HOURS} hours at run average</dt><dd>{usd(cost.monthlyUsd)}</dd>
      </dl>
      {cost.nodes.length > 0 && <ul className="resource-line-items" aria-label="Instance cost">
        {cost.nodes.map((row) => {
          const node = nodes.get(row.node);
          const profile = instanceProfile(node?.sim?.resource?.profile);
          return <li key={row.node}>
            <strong>{node?.label}</strong> <strong>{usd(row.monthlyUsd)} / mo</strong>
            {profile && <small>{profile.group}</small>}
            <small>{usd(row.unitHourlyUsd, 4)} per unit-hour · {row.peakUnits} peak units</small>
            {row.monthlyUsdCap !== undefined && <small>{usd(row.monthlyUsdCap)} monthly cap per unit</small>}
          </li>;
        })}
      </ul>}
      {!!usage?.nodes.length && <ul className="resource-line-items" aria-label="Storage and transfer cost">
        {usage.nodes.flatMap(({ node, storage, egress, cpu }) => {
          const name = nodes.get(node)?.label;
          return [
            storage && <li key={`${node}-storage`}>
              <strong>{name} storage</strong> <strong>{usd(storage.monthlyUsd)} / mo</strong>
              <small>{rate(storage.allocatedGiB)} GiB allocated · {usd(storage.runUsd, 6)} for this run</small>
            </li>,
            egress && <li key={`${node}-egress`}>
              <strong>{name} outbound</strong> <strong>{usd(egress.monthlyUsd)} / mo</strong>
              <small>{rate(egress.runGiB)} GiB in this run · {usd(egress.runUsd, 6)} for this run</small>
              <small>{rate(egress.monthlyGiB)} GiB projected for {MONTH_HOURS} hours</small>
            </li>,
            cpu && <li key={`${node}-cpu`}>
              <strong>{name} surplus CPU</strong> <strong>{usd(cpu.monthlyUsd)} / mo</strong>
              <small>{rate(cpu.outstandingCredits)} credits outstanding · {usd(cpu.runUsd, 6)} charged in this run</small>
            </li>,
          ];
        })}
      </ul>}
    </> : <p>Enter a unit-hour rate or completed storage or transfer inputs to estimate costs.</p>}
    {!!usage?.incomplete.length && <p><b>Incomplete usage inputs</b><br />{usage.incomplete.map(({ node, kind }) =>
      `${nodes.get(node)?.label} ${kind === 'storage' ? 'storage' : 'outbound transfer'}`).join(', ')}</p>}
    {cost.unpriced.length > 0 && <p><b>No unit-hour estimate</b><br />{cost.unpriced.map((id) => nodes.get(id)?.label).join(', ')}</p>}
    <p className="note">The projection repeats this run's load. Hourly rates show raw transfer and simulated CPU charges before monthly allowances and tiers. Billing minimums and taxes are separate.</p>
  </details>;
}

export function UsageCostControls({ node, change }: {
  node: DNode; change: (patch: Partial<NodeSim>, field: string) => void;
}) {
  const usage = node.sim?.usage;
  const setUsage = (next: ResourceUsage, key: string) =>
    change({ usage: Object.keys(next).length ? next : undefined }, key);
  const field = (key: keyof typeof USAGE_LIMITS, label: string) =>
    <ResourceNumber label={label} min={0} max={USAGE_LIMITS[key]} value={usage?.[key]} onUpdate={(value) => {
      const next = { ...usage, [key]: value };
      if (value === undefined) delete next[key];
      setUsage(next, key);
    }} />;
  const tiers = usage?.egressTiers ?? [];
  const setTiers = (next: typeof tiers) => {
    const settings = { ...usage };
    if (next.length) settings.egressTiers = next; else delete settings.egressTiers;
    setUsage(settings, 'egressTiers');
  };
  return <details className="resource-settings usage-settings">
    <summary>Storage and outbound transfer</summary>
    <div className="resource-fields">
      {field('storageGiB', 'Allocated storage (GiB)')}
      {field('storageUsdPerGiBMonth', 'Storage price (USD per GiB-month)')}
      <p className="note">Use the total storage allocated to this block. It accrues while idle or unavailable.</p>
      {field('egressKiB', 'Outbound data (KiB per accepted operation)')}
      {field('egressUsdPerGiB', 'Outbound transfer price (USD per GiB)')}
      <p className="note">Use average billable data sent per accepted operation. Enter it on the block where the charge applies.</p>
      <details className="resource-workload transfer-tiers">
        <summary>Allowance and price tiers</summary>
        {field('egressAllowanceGiB', 'Included outbound GiB per month')}
        <p className="note">Apply each tier after the included data. The base rate applies to any remaining transfer.</p>
        {tiers.map((tier, index) => <div className="tier-fields" key={index}>
          <ResourceNumber label={`Tier ${index + 1} size (GiB)`} value={tier.nextGiB} min={0.001} max={1e9}
            onUpdate={(value) => { if (value !== undefined) setTiers(tiers.map((row, i) => i === index ? { ...row, nextGiB: value } : row)); }} />
          <ResourceNumber label={`Tier ${index + 1} price (USD per GiB)`} value={tier.usdPerGiB} min={0} max={1e6}
            onUpdate={(value) => { if (value !== undefined) setTiers(tiers.map((row, i) => i === index ? { ...row, usdPerGiB: value } : row)); }} />
          <button type="button" className="btn btn--sm" onClick={() => setTiers(tiers.filter((_, i) => i !== index))}>Remove tier {index + 1}</button>
        </div>)}
        <button type="button" className="btn btn--sm" disabled={tiers.length >= 6}
          onClick={() => setTiers([...tiers, { nextGiB: 100, usdPerGiB: usage?.egressUsdPerGiB ?? 0 }])}>Add price tier</button>
      </details>
    </div>
  </details>;
}
