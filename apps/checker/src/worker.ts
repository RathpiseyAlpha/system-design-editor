// The worker side of runner.ts: one job in, one answer out, then the runner ends the thread.
import { parentPort } from 'node:worker_threads';
import { checkDiagram, checkLab } from '@archboard/engine';

parentPort!.once('message', (job: { diagram: unknown } & ({ ruleset: unknown } | { lab: unknown })) => {
  parentPort!.postMessage('lab' in job ? checkLab(job.diagram, job.lab) : checkDiagram(job.diagram, job.ruleset));
});
