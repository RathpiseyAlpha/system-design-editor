import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fromTemplate, simulate, traceRequest } from '@archboard/engine';
import { isRunCurrent, useSim } from './store.ts';

const initial = useSim.getState();
class FakeWorker extends EventTarget {
  static pending: (() => void)[] = [];
  terminate() {}
  postMessage(data: { id: number; diagram: Parameters<typeof simulate>[0]; scenario: unknown; trace?: { at: number; request: number } }) {
    FakeWorker.pending.push(() => this.dispatchEvent(new MessageEvent('message', { data: { id: data.id, ...(data.trace ? traceRequest(data.diagram, data.scenario, data.trace.at, data.trace.request) : simulate(data.diagram, data.scenario)) } })));
  }
}
beforeEach(() => { vi.stubGlobal('Worker', FakeWorker); FakeWorker.pending = []; useSim.setState(initial, true); });
const finish = async (work: Promise<void>) => { FakeWorker.pending.shift()!(); await work; };

describe('simulation state and worker results', () => {
  it('marks scenario changes stale, not just diagram changes, and discards an outdated in-flight run', async () => {
    const d = fromTemplate('three-tier');
    await finish(useSim.getState().run(d));
    expect(isRunCurrent(useSim.getState(), d)).toBe(true);
    useSim.getState().setConfig((c) => ({ ...c, seed: 2 }));
    expect(isRunCurrent(useSim.getState(), d)).toBe(false);
    const pending = useSim.getState().run(d);
    useSim.getState().setConfig((c) => ({ ...c, seed: 3 }));
    await finish(pending);
    expect(isRunCurrent(useSim.getState(), d)).toBe(false);
    expect(useSim.getState().playing).toBe(false);
  });

  it('steps a paused request, advances request numbers, and clears narration on seek/play', async () => {
    const d = fromTemplate('three-tier');
    await finish(useSim.getState().run(d));
    useSim.getState().seek(5);
    await finish(useSim.getState().step(d));
    expect(useSim.getState().trace?.t).toBe(5);
    await useSim.getState().step(d);
    expect(useSim.getState().traceAt).toBe(1);
    await finish(useSim.getState().step(d, true));
    expect(useSim.getState().trace?.request).toBe(1);
    useSim.getState().play(true);
    expect(useSim.getState().trace).toBeNull();
    await finish(useSim.getState().step(d));
    useSim.getState().seek(9);
    expect(useSim.getState().trace).toBeNull();
    expect(useSim.getState().at).toBe(9);
  });

  it('ignores an in-flight trace after the scenario changes', async () => {
    const d = fromTemplate('three-tier');
    await finish(useSim.getState().run(d));
    const pending = useSim.getState().step(d);
    useSim.getState().setConfig((c) => ({ ...c, duration: 60 }));
    await finish(pending);
    expect(useSim.getState().trace).toBeNull();
    expect(useSim.getState().tracing).toBe(false);
  });

  it('cancels a run and allows a clean restart while the obsolete result is ignored', async () => {
    const d = fromTemplate('three-tier');
    const first = useSim.getState().run(d);
    useSim.getState().cancel();
    await first;
    expect(useSim.getState()).toMatchObject({ result: null, running: false });
    FakeWorker.pending.shift()!();
    await finish(useSim.getState().run(d));
    expect(isRunCurrent(useSim.getState(), d)).toBe(true);
  });
});
