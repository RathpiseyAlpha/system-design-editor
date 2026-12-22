// Run with PORTABLE_PLAYWRIGHT pointing at an installed playwright package entry.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import lab from '../challenges/labs/survive-a-zone.lab.json' with { type: 'json' };
import solution from '../challenges/labs/survive-a-zone.lab.solution.json' with { type: 'json' };

const base = new URL(process.argv[2] ?? 'http://127.0.0.1:4320/');
const entry = process.env.PORTABLE_PLAYWRIGHT;
const { firefox, webkit, devices } = await import(entry ? pathToFileURL(entry).href : 'playwright');
const artifacts = new URL('../artifacts/verification/', import.meta.url);
const axe = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const file = (object, name) => ({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(object)) });
const wait = (page, fn) => page.waitForFunction(fn, undefined, { timeout: 15000 });
let passed = 0;
const pass = (label) => { console.log(`PASS ${label}`); passed++; };

async function checkAccessibility(page, scope) {
  await page.addScriptTag({ content: axe });
  const violations = await page.evaluate(async (selector) => {
    const result = await window.axe.run(selector, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] } });
    return result.violations.map(({ id, nodes }) => [id, nodes.map((node) => node.target)]);
  }, scope);
  assert.deepEqual(violations, []);
}

async function openLab(page) {
  await page.goto(new URL('/app/?lab=survive-a-zone', base).href);
  await page.getByRole('heading', { name: 'Survive a zone outage' }).waitFor();
}

async function desktop(engine, browserName) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, colorScheme: 'light', reducedMotion: 'reduce' });
    await openLab(page);
    const panel = page.getByRole('complementary', { name: 'Simulation lab' });
    assert.match(await panel.ariaSnapshot(), /Scenario|Zone A outage/);
    await panel.getByRole('button', { name: 'Check all' }).click();
    await panel.getByText('1 / 6', { exact: true }).waitFor();
    pass(`${browserName} exposes the lab brief and scores the starter 1/6`);

    await page.locator('[data-block="app-a"]').focus();
    await page.keyboard.press('Enter');
    assert(await page.getByLabel('Capacity, req/s each').isDisabled());
    assert(await page.getByLabel('Latency, ms').isDisabled());
    assert(await page.getByLabel('Instances', { exact: true }).isEnabled());
    pass(`${browserName} exposes editable instances and locked capacity and latency`);

    await panel.getByRole('combobox', { name: 'Scenario' }).selectOption('peak');
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await wait(page, () => Boolean(document.querySelector('.sim-results')?.dataset.summary));
    await page.getByRole('button', { name: 'Step request' }).click();
    await page.locator('[data-request-trace]').waitFor();
    pass(`${browserName} runs the fixed peak and narrates a request`);

    await page.getByRole('button', { name: 'Design', exact: true }).click();
    await page.locator('input[type=file]:not([aria-label])').setInputFiles(file(solution, 'solution.json'));
    await page.locator('[data-block="app-b"]').waitFor();
    await page.getByRole('button', { name: 'Simulate', exact: true }).click();
    await panel.getByText('The diagram changed. Check all again to update the score.').waitFor();
    await panel.getByRole('button', { name: 'Check all' }).click();
    await panel.getByText('6 / 6', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await wait(page, () => JSON.parse(document.querySelector('.sim-results')?.dataset.summary ?? '{}').verdict === 'handles');
    await page.locator('.notice button').click({ timeout: 1000 }).catch(() => {});
    await checkAccessibility(page, '.lab-panel');
    await page.screenshot({ path: fileURLToPath(new URL(`lab-${browserName}-desktop.png`, artifacts)) });
    pass(`${browserName} scores the solution 6/6, flags stale scores, and passes the lab accessibility scan`);

    await page.getByRole('button', { name: 'Present', exact: true }).click();
    await page.getByRole('region', { name: 'Recorded outcome' }).waitFor();
    await page.getByRole('button', { name: 'Next second' }).click();
    assert.equal(await page.locator('[data-review-second]').getAttribute('data-review-second'), '1');
    await page.getByRole('button', { name: 'Exit', exact: true }).click();
    await page.locator('.experiment > summary').click();
    await page.locator('.review-export > summary').click();
    const downloaded = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download HTML review' }).click();
    const scratch = await mkdtemp(join(tmpdir(), 'archboard-offline-'));
    const reviewPath = join(scratch, 'review.html');
    try {
      await (await downloaded).saveAs(reviewPath);
      const offlineContext = await browser.newContext({ offline: true });
      try {
        const offline = await offlineContext.newPage();
        await offline.goto(pathToFileURL(reviewPath).href);
        await wait(offline, () => document.querySelector('#metrics')?.textContent.includes('1,000 of 1,000 req/s served'));
      } finally {
        await offlineContext.close();
      }
    } finally {
      await unlink(reviewPath).catch(() => {});
      await rmdir(scratch);
    }
    pass(`${browserName} presents a completed run and opens the downloaded HTML review offline`);

    await page.evaluate(({ origin, lab, solution }) => {
      window.qaLabMessages = [];
      window.addEventListener('message', (event) => {
        if (event.origin === origin && event.source === document.querySelector('#qa-lab-frame').contentWindow) window.qaLabMessages.push(event.data);
      });
      const iframe = document.createElement('iframe');
      iframe.id = 'qa-lab-frame';
      iframe.title = 'Lab embed test';
      iframe.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:99';
      iframe.src = `/embed/?mode=lab&origin=${encodeURIComponent(origin)}`;
      document.body.append(iframe);
      window.qaSendLab = (withLab, readOnly) => iframe.contentWindow.postMessage({
        v: 1, type: 'load', diagram: solution, readOnly, ...(withLab ? { lab } : {}),
      }, origin);
    }, { origin: base.origin, lab, solution });
    await wait(page, () => window.qaLabMessages.some((item) => item.type === 'ready' && item.mode === 'lab'));
    await page.evaluate(() => window.qaSendLab(false, false));
    await wait(page, () => window.qaLabMessages.some((item) => item.type === 'error'));
    await page.evaluate(() => window.qaSendLab(true, true));
    const embed = page.frameLocator('#qa-lab-frame');
    await embed.getByRole('heading', { name: 'Survive a zone outage' }).waitFor();
    assert.equal(await embed.getByRole('button', { name: 'Design', exact: true }).count(), 0);
    await embed.getByRole('button', { name: 'Check all' }).click();
    await wait(page, () => window.qaLabMessages.some((item) => item.type === 'hints' && item.indicative && item.score === 6));
    pass(`${browserName} enforces the lab embed definition and read-only mode`);
  } finally {
    await browser.close();
  }
}

await desktop(firefox, 'firefox');
await desktop(webkit, 'webkit');

const browser = await webkit.launch();
try {
  const page = await browser.newPage({ ...devices['iPhone 13'], colorScheme: 'dark' });
  await openLab(page);
  const nav = page.getByRole('navigation', { name: 'Simulation panels' });
  assert(await nav.getByRole('button', { name: 'Lab', exact: true }).isVisible());
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await nav.getByRole('button', { name: 'Canvas', exact: true }).tap();
  await page.getByRole('button', { name: 'Run', exact: true }).tap();
  await wait(page, () => Boolean(document.querySelector('.sim-results')?.dataset.summary));
  await nav.getByRole('button', { name: 'Results', exact: true }).tap();
  await page.getByRole('button', { name: 'Present', exact: true }).tap();
  await page.getByRole('region', { name: 'Recorded outcome' }).waitFor();
  await page.getByRole('button', { name: 'Next second' }).tap();
  assert.match(await page.getByRole('region', { name: 'Recorded outcome' }).textContent(), /req\/s served/);
  pass('iPhone-sized WebKit touch simulation opens panels, runs the lab, and advances playback');
  await page.getByRole('button', { name: 'Exit', exact: true }).tap();
  await nav.getByRole('button', { name: 'Lab', exact: true }).tap();
  await page.screenshot({ path: fileURLToPath(new URL('lab-iphone-touch.png', artifacts)) });
} finally {
  await browser.close();
}
console.log(`${passed} browser workflow checks passed.`);
