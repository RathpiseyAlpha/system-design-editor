// Ask the layout worker for an auto-layout. The worker is created on first use and kept for later runs.
import type { Diagram } from '@archboard/engine';

let worker: Worker | null = null;
let seq = 0;

export function runLayout(d: Diagram): Promise<Diagram> {
  worker ??= new Worker(new URL('./layout.worker.ts', import.meta.url), { type: 'module' });
  const id = ++seq;
  const w = worker;
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      w.removeEventListener('message', onMessage);
      w.removeEventListener('error', onError);
      w.removeEventListener('messageerror', onError);
    };
    const onMessage = (e: MessageEvent<{ id: number; ok: boolean; diagram?: Diagram; error?: string }>) => {
      if (e.data.id !== id) return;
      cleanup();
      if (e.data.ok && e.data.diagram) resolve(e.data.diagram);
      else reject(new Error(e.data.error ?? 'The layout failed.'));
    };
    const onError = () => {
      cleanup();
      if (worker === w) { worker = null; w.terminate(); }
      reject(new Error('The layout worker could not finish.'));
    };
    w.addEventListener('message', onMessage);
    w.addEventListener('error', onError);
    w.addEventListener('messageerror', onError);
    try { w.postMessage({ id, diagram: d }); }
    catch (error) { cleanup(); reject(error); }
  });
}
