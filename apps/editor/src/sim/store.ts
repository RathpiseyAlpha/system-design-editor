// Simulate mode's own store (SPEC section 10: the simulation state lives apart from the diagram store, so a playing timeline
// re-renders only what shows it). The whole run is computed at once in a worker; playing moves `at` through its ticks.
import { create } from 'zustand';
import { labScenario, validateLabDiagram, type Diagram, type Scenario, type SimResult, type RequestTrace, type Lab, type LabCheckResult } from '@archboard/engine';
import { buildScenario, DEFAULT_CONFIG, type ScenarioConfig } from './scenario.ts';
import type { Experiment } from './Experiment.tsx';
import type { ReviewRun } from './review.ts';

export type Speed = 1 | 10 | 60;

interface SimState {
  config: ScenarioConfig;
  lab: Lab | null;
  labScenarioId: string;
  labChecking: boolean;
  labChecked: { diagram: Diagram; result: LabCheckResult } | null;
  setLab: (lab: Lab | null) => void;
  selectLabScenario: (id: string) => void;
  checkLab: (diagram: Diagram) => Promise<void>;
  /** A scenario opened from a file, run as it is instead of the presets. */
  custom: Scenario | null;
  /** The scenario of the last run, and the diagram it ran on (an edit since makes the run out of date). */
  ran: { scenario: Scenario; diagram: Diagram; revision: number } | null;
  revision: number;
  result: SimResult | null;
  presentation: ReviewRun | null;
  baseline: Experiment | null;
  setBaseline: (baseline: Experiment | null) => void;
  errors: string[] | null;
  running: boolean;
  at: number;
  playing: boolean;
  speed: Speed;
  trace: RequestTrace | null;
  traceAt: number;
  tracing: boolean;
  traceErrors: string[] | null;
  traceFlow: string | undefined;
  setTraceFlow: (flow: string | undefined) => void;
  setConfig: (patch: (c: ScenarioConfig) => ScenarioConfig) => void;
  setCustom: (s: Scenario | null) => void;
  run: (d: Diagram) => Promise<void>;
  seek: (t: number) => void;
  play: (on: boolean) => void;
  setSpeed: (s: Speed) => void;
  reset: () => void;
  step: (d: Diagram, nextRequest?: boolean) => Promise<void>;
  setTraceAt: (at: number) => void;
  cancel: () => void;
}

let worker: Worker | null = null;
let cancelRequest: (() => void) | undefined;
let seq = 0;
let generation = 0;
const noTrace = { trace: null, traceAt: 0, tracing: false, traceErrors: null };
export function isRunCurrent(s: Pick<SimState, 'ran' | 'revision'>, d: Diagram): boolean { return !!s.ran && s.ran.diagram === d && s.ran.revision === s.revision; }
type SimJob = { diagram: Diagram; scenario: Scenario; trace?: { at: number; request: number; flow?: string } } | { diagram: Diagram; lab: Lab };
function compute<T>(job: SimJob): Promise<T | { ok: false; errors: string[] }> {
  return new Promise((resolve) => {
    let w: Worker;
    const fail = { ok: false as const, errors: ['The simulation could not start. Try Run again.'] };
    try { w = worker ??= new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' }); }
    catch { resolve(fail); return; }
    const id = ++seq;
    const cleanup = () => {
      w.removeEventListener('message', onMessage); w.removeEventListener('error', onError); w.removeEventListener('messageerror', onError);
      if (cancelRequest === stop) cancelRequest = undefined;
    };
    const stop = () => { cleanup(); if (worker === w) { w.terminate(); worker = null; } resolve(fail); };
    const onMessage = (e: MessageEvent) => {
      if (e.data.id !== id) return;
      cleanup();
      resolve(e.data);
    };
    const onError = stop;
    w.addEventListener('message', onMessage);
    w.addEventListener('error', onError);
    w.addEventListener('messageerror', onError);
    cancelRequest = stop;
    try { w.postMessage({ id, ...job }); } catch { stop(); }
  });
}
function invalidate() { generation++; cancelRequest?.(); }

export const useSim = create<SimState>()((set, get) => ({
  config: DEFAULT_CONFIG,
  lab: null,
  labScenarioId: '',
  labChecking: false,
  labChecked: null,
  setLab: (lab) => {
    invalidate();
    const labScenarioId = lab?.scenarios[0]?.id ?? '';
    set((s) => ({
      lab, labScenarioId, custom: lab ? labScenario(lab, labScenarioId) ?? null : null, labChecking: false, labChecked: null,
      result: null, ran: null, baseline: null, presentation: null, playing: false, running: false, at: 0,
      revision: s.revision + 1, errors: null, traceFlow: undefined, ...noTrace,
    }));
  },
  selectLabScenario: (labScenarioId) => {
    const lab = get().lab;
    const custom = lab && labScenario(lab, labScenarioId);
    if (!custom) return;
    invalidate();
    set((s) => ({ labScenarioId, custom, running: false, playing: false, labChecking: false, revision: s.revision + 1, errors: null, ...noTrace }));
  },
  checkLab: async (diagram) => {
    const s = get();
    if (!s.lab || s.running || s.tracing || s.labChecking) return;
    invalidate();
    const token = generation;
    set({ labChecking: true, playing: false, errors: null, ...noTrace });
    const r = await compute<{ ok: true; result: LabCheckResult }>({ diagram, lab: s.lab });
    if (token !== generation) return;
    set(r.ok ? { labChecking: false, labChecked: { diagram, result: r.result } } : { labChecking: false, errors: r.errors });
  },
  custom: null,
  ran: null,
  revision: 0,
  result: null,
  presentation: null,
  baseline: null,
  setBaseline: (baseline) => set({ baseline }),
  errors: null,
  running: false,
  at: 0,
  playing: false,
  speed: 10,
  traceFlow: undefined,
  setTraceFlow: (traceFlow) => { invalidate(); set({ traceFlow, running: false, playing: false, labChecking: false, ...noTrace }); },
  ...noTrace,
  setConfig: (patch) => { invalidate(); set((s) => ({ config: patch(s.config), revision: s.revision + 1, errors: null, running: false, playing: false, ...noTrace })); },
  setCustom: (custom) => { invalidate(); set((s) => ({ custom, revision: s.revision + 1, errors: null, running: false, playing: false, ...noTrace })); },
  cancel: () => { invalidate(); set({ running: false, labChecking: false, ...noTrace }); },
  run: async (d) => {
    const s = get();
    if (s.labChecking) return;
    const labErrors = s.lab ? validateLabDiagram(d, s.lab) : [];
    if (labErrors.length) { set({ errors: labErrors }); return; }
    const fixed = s.lab ? labScenario(s.lab, s.labScenarioId) : undefined;
    const custom = fixed ?? s.custom;
    const built = custom ? { ok: true as const, scenario: custom } : buildScenario(s.config, d);
    if (!built.ok) { set({ errors: built.errors }); return; }
    invalidate();
    const token = generation;
    set({ running: true, errors: null, playing: false, ...noTrace });
    const r = await compute<{ ok: true; result: SimResult }>({ diagram: d, scenario: built.scenario });
    if (token !== generation) return;
    if (!r.ok) { set({ running: false, errors: r.errors }); return; }
    set({ running: false, result: r.result, ran: { scenario: built.scenario, diagram: d, revision: s.revision }, traceFlow: undefined, at: 0, playing: true });
  },
  seek: (t) => {
    if (get().labChecking) return;
    const n = get().result?.ticks.length ?? 0;
    invalidate();
    set({ at: Math.max(0, Math.min(n - 1, Math.round(t))), running: false, playing: false, ...noTrace });
  },
  play: (on) => {
    const s = get();
    if (s.labChecking) return;
    if (on && s.result && s.at >= s.result.ticks.length - 1) set({ at: 0 });
    invalidate();
    set({ playing: on && !!s.result, running: false, ...noTrace });
  },
  setSpeed: (speed) => set({ speed }),
  reset: () => { invalidate(); set({ at: 0, playing: false, running: false, ...noTrace }); },
  step: async (d, nextRequest = false) => {
    const s = get();
    if (s.running || s.tracing || s.labChecking || !isRunCurrent(s, d) || !s.ran) return;
    if (s.trace && !nextRequest) { set({ playing: false, traceAt: Math.min(s.trace.steps.length - 1, s.traceAt + 1) }); return; }
    const token = ++generation;
    set({ playing: false, tracing: true, traceErrors: null });
    const r = await compute<{ ok: true; trace: RequestTrace }>({ diagram: d, scenario: s.ran.scenario,
      trace: { at: s.at, request: nextRequest && s.trace ? s.trace.request + 1 : 0, flow: s.traceFlow } });
    if (token !== generation) return;
    set(r.ok ? { trace: r.trace, traceAt: 0, tracing: false } : { trace: null, traceAt: 0, tracing: false, traceErrors: r.errors });
  },
  setTraceAt: (at) => set((s) => ({ traceAt: Math.max(0, Math.min((s.trace?.steps.length ?? 1) - 1, at)), playing: false })),
}));

/** Pinned experiments and open scenarios can contain private diagrams. Clear them on account exit. */
export function resetSimulation() {
  invalidate();
  useSim.setState(useSim.getInitialState());
}
