// Apply the same capacity model as the editor to a measurement from check_release_docker.py.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = new URL('../', import.meta.url);
const evidence = new URL('artifacts/verification/application-workload-calibration.json', root);
const measurement = JSON.parse(await readFile(evidence, 'utf8'));
const engine = await build({
  stdin: { contents: "export { calibrateResource, simulate } from './packages/engine/src/index.ts';", resolveDir: fileURLToPath(root) },
  bundle: true, write: false, format: 'esm', platform: 'node',
});
const { calibrateResource, simulate } = await import(`data:text/javascript;base64,${Buffer.from(engine.outputFiles[0].text).toString('base64')}`);
const resource = {
  useForCapacity: true,
  vcpus: measurement.vm_model.vcpus,
  ramGiB: measurement.vm_model.ram_mib / 1024,
  cpuTarget: 70,
  cpuMs: measurement.cpu_ms_per_request_net_of_idle,
  residentMiB: measurement.sampled_peak_resident_mib,
  requestMiB: 1 / 16,
  holdMs: measurement.observed_http_p95_ms,
};
const estimate = calibrateResource(resource);
const diagram = {
  format: 'archboard', version: 1, title: 'Measured diagram list reads', show: 'generic', zones: [],
  nodes: [
    { id: 'clients', label: 'Reviewers', role: 'client', x: 0, y: 0 },
    { id: 'api', label: 'Archboard API', role: 'service', x: 3, y: 0, sim: { instances: 1, resource } },
  ],
  edges: [{ id: 'request', from: 'clients', to: 'api', kind: 'request' }],
};
const outcome = simulate(diagram, {
  format: 'archboard-scenario', version: 1, title: 'Observed load', duration: 8, seed: 1,
  load: [{ from: 'clients', rps: [[0, measurement.tested_rps]] }], events: [], expect: { errorRate: 0 },
});
assert(outcome.ok, 'The measured inputs should produce a runnable scenario.');
const { served, offered } = outcome.result.summary;
assert.equal(served, offered, 'The measured workload should fit within the projected capacity.');
const report = {
  ...measurement,
  calibration: {
    resource, ...estimate, modeled_at_observed_rate: { offered, served },
    assumptions: [
      'The CPU target is 70%.',
      'The sampled peak process RSS is reserved as a conservative baseline.',
      '64 KiB per request is an assumption. End-to-end measured p95 is the holding time.',
      'The calibrated capacity is a projection. The benchmark did not measure saturation or represent provider billing.',
    ],
  },
};
await writeFile(evidence, JSON.stringify(report, null, 2) + '\n');
console.log(`PASS ${measurement.tested_rps} req/s observed and served in the model. Projected capacity ${estimate.capacity.toFixed(1)} req/s per unit (${estimate.limitedBy}).`);
