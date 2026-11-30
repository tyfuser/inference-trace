import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium } from 'playwright';

const port = process.env.INFERENCE_TRACE_TEST_PORT ?? 4187;
const base = `http://127.0.0.1:${port}/inference-trace/`;
const server = spawn(process.execPath, ['scripts/serve.mjs'], {
  env: { ...process.env, INFERENCE_TRACE_PORT: port }, stdio: 'ignore',
});
let browser;

try {
  for (let attempt = 0; attempt < 40; attempt++) {
    if (server.exitCode !== null) throw new Error('Test server exited.');
    if (await fetch(base).then((response) => response.ok).catch(() => false)) break;
    if (attempt === 39) throw new Error('Test server timed out.');
    await pause(100);
  }
  browser = await chromium.launch(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {});
  const original = JSON.parse(await readFile('web/data/m4.json', 'utf8'));
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error));

  const response = await page.goto(base);
  assert.equal(response.status(), 200);
  await page.locator('#viewer').waitFor();
  assert.match(await page.locator('#headline-stat').innerText(), /96\/96[\s\S]*→\s*20\/96/);
  assert.equal(await page.locator('#request-title').innerText(), 'Request #27');
  assert.match(await page.locator('#signal').innerText(), /276 ms[\s\S]*Missed first-content target/);
  assert.ok(await page.locator('#request-tracks').evaluate((node) => node.getBoundingClientRect().bottom <= 720));
  assert.equal(await page.locator('#run-tracks [data-id]').count(), 64);

  await page.locator('#run-tracks [data-id="26"][data-concurrency="4"]').click();
  assert.equal(await page.locator('#request-title').innerText(), 'Request #26');
  await page.getByRole('button', { name: 'Next request' }).press('Enter');
  assert.equal(await page.locator('#request-title').innerText(), 'Request #27');
  await page.locator('.detail-pick[data-pick="1"]').press('Enter');
  assert.match(await page.locator('#signal').innerText(), /83 ms[\s\S]*Met both latency targets/);
  await page.getByRole('button', { name: 'Show all events' }).click();
  assert.equal(await page.locator('#event-table button').count(), 83);
  await page.getByRole('button', { name: /^First content,/ }).click();
  const cursor = await page.locator('#cursor-1').getAttribute('d');
  assert.ok(cursor && cursor.includes('v40'));

  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download selected request events' }).click();
  const download = await downloadEvent;
  assert.equal(download.suggestedFilename(), 'block-3-concurrency-1-request-27.json');
  const downloaded = JSON.parse(await readFile(await download.path(), 'utf8'));
  assert.deepEqual(downloaded.request, original.runs.find((run) => run.id === 'b3-c1').requests[26]);

  await page.locator('#file').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('bad') });
  await page.locator('#notice').waitFor();
  assert.match(await page.locator('#notice').innerText(), /not valid JSON/);
  const privateCapture = structuredClone(original);
  privateCapture.label = '<img src=x onerror=alert(1)>';
  privateCapture.runs = [privateCapture.runs[0]];
  await page.locator('#file').setInputFiles({ name: 'capture.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(privateCapture)) });
  await page.waitForFunction(() => document.querySelector('#headline').textContent.startsWith('<img'));
  assert.equal(await page.locator('#headline img').count(), 0);
  assert.equal(await page.locator('#request-tracks .detail-row').count(), 1);
  assert.equal(await page.getByRole('button', { name: 'Copy link to selection' }).count(), 0);
  await page.getByRole('button', { name: 'Restore sample' }).click();
  assert.equal(await page.locator('#headline').innerText(), 'The cost of concurrency');
  assert.equal(await page.locator('#request-tracks .detail-row').count(), 2);
  assert.deepEqual(errors, []);

  for (const width of [320, 390]) {
    const phone = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: true, isMobile: true });
    await phone.goto(base + '#block=1&request=4&concurrency=4');
    await phone.locator('#viewer').waitFor();
    assert.equal(await phone.locator('#request-title').innerText(), 'Request #04');
    assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth), width);
    await phone.getByRole('button', { name: 'Previous request' }).tap();
    assert.equal(await phone.locator('#request-title').innerText(), 'Request #03');
    await phone.close();
  }
  const delayed = await browser.newPage();
  let resume;
  const waiting = new Promise((resolve) => { resume = resolve; });
  await delayed.route('**/data/m4.json', async (route) => { await waiting; await route.continue(); });
  await delayed.goto(base);
  await delayed.locator('#pending').waitFor();
  await delayed.locator('#file').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('bad') });
  await delayed.locator('#notice').waitFor();
  resume();
  await delayed.locator('#viewer').waitFor();
  assert.match(await delayed.locator('#notice').innerText(), /not valid JSON/);
  await delayed.close();

  const film = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
  const filmResponse = await film.goto(base + 'film.html');
  assert.equal(filmResponse.status(), 200);
  assert.equal(await film.locator('video track').count(), 2);
  assert.equal(await film.locator('video').getAttribute('playsinline'), '');
  const bytes = await film.request.get(base + 'media/inference-trace.mp4', { headers: { Range: 'bytes=0-127' } });
  assert.equal(bytes.status(), 206);
  const start = await bytes.body();
  assert.equal(start.subarray(4, 8).toString(), 'ftyp');
  const captions = await film.request.get(base + 'media/film-zh.vtt');
  assert.match(await captions.text(), /^WEBVTT[\s\S]*并发 4/);
  await film.close();

  console.log('Desktop, phone, deep links, paired drill-down, export, cold import recovery and film assets passed.');
} finally {
  await browser?.close();
  if (server.exitCode === null) {
    server.kill();
    await once(server, 'exit');
  }
}
