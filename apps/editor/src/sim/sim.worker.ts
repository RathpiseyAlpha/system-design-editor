// Runs a simulation off the main thread (SPEC section 13.4): the same engine the checker runs in Node.
import { checkLab, simulate, traceRequest, type Diagram } from '@archboard/engine';

self.onmessage = (e: MessageEvent<{ id: number; diagram: Diagram } & ({ lab: unknown } | { scenario: unknown; trace?: { at: number; request: number; flow?: string } })>) => {
  try {
    const { id, diagram } = e.data;
    const job = e.data;
    const result = 'lab' in job ? checkLab(diagram, job.lab)
      : job.trace ? traceRequest(diagram, job.scenario, job.trace.at, job.trace.request, job.trace.flow) : simulate(diagram, job.scenario);
    self.postMessage({ id, ...result });
  } catch (err) {
    self.postMessage({ id: e.data.id, ok: false, errors: [String((err as Error)?.message ?? err)] });
  }
};
