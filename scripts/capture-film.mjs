import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { firstContent, summarize } from '../web/trace.mjs';

const out = resolve(process.argv[2] ?? 'captures/film');
const origin = process.env.INFERENCE_TRACE_FILM_URL ?? 'http://127.0.0.1:4173/inference-trace/';
const trace = JSON.parse(await readFile(new URL('../web/data/m4.json', import.meta.url)));
const serial = summarize(trace.runs.filter((run) => run.concurrency === 1), trace.protocol);
const parallel = summarize(trace.runs.filter((run) => run.concurrency === 4), trace.protocol);
const request = trace.runs.find((run) => run.id === 'b3-c4').requests.find((entry) => entry.id === 27);
const pairedRequest = trace.runs.find((run) => run.id === 'b3-c1').requests.find((entry) => entry.id === 27);
const asNumber = (value) => Math.round(value).toLocaleString('en-US');
const first = asNumber(firstContent(request));
const missed = asNumber(firstContent(request) - trace.protocol.firstSloMs);
const firstTarget = asNumber(trace.protocol.firstSloMs);
const summary = execFileSync(process.execPath, ['scripts/verify.mjs', '--table', 'web/data/m4.json'], {
  cwd: fileURLToPath(new URL('../', import.meta.url)), encoding: 'utf8',
}).trimEnd();
const viewport = { width: 1440, height: 810 };
let take = 0;
const browser = await chromium.launch(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {});
await mkdir(out, { recursive: true });

const presentation = `
  body.shot { background:#242c25; color:#f4efe4; overflow:hidden; }
  .shot .topbar,.shot .site-footer,.shot .skip,.shot .intro,.shot .comparison { display:none !important; }
  .shot .workspace { margin:0; width:100%; max-width:none; padding:0; }
  .shot #viewer { position:absolute; left:55px; right:55px; top:203px; color:#222921; background:#f4f1ea; max-height:530px; overflow:hidden; padding:16px 17px 19px; border-radius:4px; }
  .shot .section-bar { min-height:40px; }
  .shot .track-meta strong,.shot .detail-pick { font-size:19px; }
  .shot .track-meta span,.shot .detail-pick span { font-size:15px; }
  .shot .legend,.shot .axis-label,.shot .ruler { font-size:14px; }
  .shot .section-bar h2 { font-size:24px; }
  .shot .control select { font-size:16px; }
  .shot .overview, .shot .inspection { padding:10px 16px 12px; }
  .shot .detail-row, .shot .detail-plot { min-height:56px; }
  .shot .connection { height:29px; }
  .shot .evidence { margin-top:7px; }
  .shot .evidence summary { min-height:34px; }
  .shot .log .table-wrap { max-height:176px; }
  .shot .workspace { --gutter:175px; }
  .shot .request-bar h2 { font-size:38px; }
  .shot.just-detail #viewer { top:223px; max-height:468px; padding:16px; }
  .shot.just-detail .overview,.shot.just-detail .connection { display:none; }
  .shot.just-detail .inspection { padding:16px 20px 19px; }
  .shot.just-detail .detail-row,.shot.just-detail .detail-plot { min-height:61px; }
  .shot.just-detail .signal-header { font-size:51px; }
  .shot.just-detail .log-controls { min-height:36px; }
  .shot.cold #viewer { top:236px; max-height:505px; }
    .shot.showcase #viewer { top:145px; left:572px; right:50px; max-height:499px; }
  .shot.showcase .deck { top:145px; width:480px; }
  .shot.showcase .deck h1 { font-size:116px; }
  .shot.showcase .deck p { font-size:34px; max-width:15ch; }
  .shot.showcase .request-bar h2 { font-size:32px; }
  .shot.showcase .foot { bottom:43px; }
  .shot.showcase .foot strong { font-size:29px; }
  .shot.cover #viewer { top:543px; max-height:228px; }
  .shot.cover .deck p { display:none; }
  .shot.cover .deck h1 { font-size:92px; }
  .shot.cover .foot, .shot.cover .request-bar,.shot.cover .evidence { display:none; }
  .shot.cover .track-meta { display:none; }
  .shot.cover .detail-row { grid-template-columns:1fr; }
  .shot.cover .ruler-grid { display:none; }
  .shot.cover .cover-proof { position:absolute; left:57px; right:57px; top:231px; display:grid; grid-template-columns:1fr 1fr; padding:14px 0 0; gap:30px; border-top:1px solid #687367; }
  .shot.cover .cover-proof p { font:600 44px/1.1 var(--sans); }
  .shot.cover .cover-proof strong { display:block; font:600 124px/.98 var(--serif); margin-top:7px; letter-spacing:-.05em; }
  .shot.cover .cover-proof div:nth-child(2) strong { color:#edac8c; }
  .shot.cover .cover-caption { position:absolute; left:56px; top:438px; font:520 37px/1.2 var(--sans); color:#d9d9cc; }
  .shot.cover .cover-play { position:absolute; top:51px; right:54px; border:1px solid #818d7f; border-radius:4px; padding:10px 15px; font:600 27px/1.2 var(--sans); }
  .shot .deck { position:absolute; left:56px; right:54px; top:39px; z-index:9; pointer-events:none; }
  .shot .deck .eyebrow,.stage .eyebrow { display:flex; align-items:center; gap:12px; color:#e6a88a; font:650 24px/1.3 var(--sans); }
  .shot .deck img,.stage .eyebrow img { height:31px; width:31px; }
  .shot .deck h1,.stage h1 { color:#f4efe4; max-width:none; font:400 78px/.98 var(--serif); letter-spacing:-.055em; margin:11px 0 10px; }
  .shot .deck p,.stage .deck-note { color:#d6d7c9; font:450 32px/1.2 var(--sans); letter-spacing:-.026em; }
  .shot .foot,.stage .foot { position:absolute; inset:auto 56px 20px; display:flex; justify-content:space-between; color:#bfc5b6; font:500 20px/1.25 var(--sans); letter-spacing:0; z-index:9; }
  .shot .foot strong,.stage .foot strong { color:#e6a88a; font-weight:650; }
  .shot .spot { position:fixed; z-index:20; width:29px; height:29px; border:2px solid #a63e27; border-radius:50%; outline:2px solid #f4f1ea; background:#f4f1ea38; display:none; pointer-events:none; transform:translate(-50%,-50%); }
  .shot .spot.pulse { background:#b3482caa; }
  body.stage { margin:0; background:#242c25; color:#f4efe4; overflow:hidden; }
  .stage .slate { position:absolute; inset:42px 56px 59px; }
  .stage h1 { margin:13px 0 13px; }
  .stage .trade { display:grid; grid-template-columns: 1fr 1fr; column-gap:46px; margin-top:34px; border-top:1px solid #667362; }
  .stage .trade article { border-bottom:1px solid #667362; padding:20px 0 19px; }
  .stage .trade article:nth-child(even) { border-left:1px solid #667362; padding-left:34px; }
  .stage .trade h2 { font:600 43px/1.08 var(--sans); letter-spacing:-.036em; margin-bottom:14px; }
  .stage .trade big { font:600 101px/.98 var(--serif); letter-spacing:-.06em; font-variant-numeric:lining-nums tabular-nums; }
  .stage .trade small { color:#d6d7c9; font:500 30px/1.11 var(--sans); margin-left:10px; letter-spacing:-.025em; }
  .stage .trade .emphasis { color:#f3ad8c; }
  .stage .trade .legendette { font:580 33px/1.05 var(--sans); color:#dbe0d1; margin:0 0 7px; }
  .stage .terminal { border-top:1px solid #667362; margin-top:45px; padding:18px 0; font:500 31px/1.5 var(--mono); color:#efeadc; white-space:pre; }
  .stage .terminal strong { color:#f3ad8c; font-weight:650; }
  .stage .stamp { margin-top:26px; padding-top:17px; border-top:1px solid #667362; font:500 33px/1.22 var(--sans); }
`;

function footer(left, right) {
  return `<div class="foot"><span>${left}</span><strong>${right}</strong></div>`;
}

async function wrap(page, heading, supporting, phase, mode = '') {
  await page.goto(origin + '?film-take=' + (++take) + '#block=3&request=27&concurrency=4');
  await page.locator('#viewer').waitFor();
  await page.addStyleTag({ content: presentation });
  await page.evaluate(({ heading, supporting, phase, mode }) => {
    document.body.classList.add('shot');
    if (mode) document.body.classList.add(mode);
    const title = document.createElement('div');
    title.className = 'deck';
    title.innerHTML = `<div class="eyebrow"><img src="./media/mark.svg" alt="">Inference Trace</div><h1>${heading}</h1><p>${supporting}</p>`;
    document.body.append(title);
    const foot = document.createElement('div');
    foot.className = 'foot';
    foot.innerHTML = `<span>Apple M4 · Qwen2.5-0.5B · llama.cpp b12859</span><strong>${phase}</strong>`;
    document.body.append(foot);
    const cursor = document.createElement('i');
    cursor.className = 'spot';
    document.body.append(cursor);
  }, { heading, supporting, phase, mode });
  await page.evaluate(() => document.fonts.ready);
}

async function pointer(page, locator, start, duration = 1200) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Film pointer target is missing.');
  const target = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const frames = 15;
  for (let index = 0; index <= frames; index++) {
    const t = index / frames;
    const value = t * t * (3 - 2 * t);
    await page.locator('.spot').evaluate((node, coords) => Object.assign(node.style, {
      display: 'block', left: coords.x + 'px', top: coords.y + 'px',
    }), { x: start.x + (target.x - start.x) * value, y: start.y + (target.y - start.y) * value });
    await page.waitForTimeout(duration / frames);
  }
  await page.mouse.move(target.x, target.y);
  await page.locator('.spot').evaluate((node) => node.classList.add('pulse'));
  await page.mouse.click(target.x, target.y);
  await page.waitForTimeout(320);
  await page.locator('.spot').evaluate((node) => node.classList.remove('pulse'));
  return target;
}

async function slate(page, content) {
  await page.goto(origin);
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${origin}style.css"><style>${presentation}</style></head><body class="stage"><main class="slate">${content}</main></body></html>`, {waitUntil:'load'});
  await page.evaluate(() => document.fonts.ready);
}

async function motionClip(name, shoot) {
  const context = await browser.newContext({ viewport, recordVideo: { dir: out, size: viewport } });
  const page = await context.newPage();
  const video = page.video();
  try {
    await shoot(page);
  } finally {
    await context.close();
  }
  await video.saveAs(resolve(out, name + '.webm'));
}

async function reveal(locator, duration = 430) {
  await locator.evaluate((node, duration) => node.animate(
    [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'translateY(0)' }],
    { duration, easing: 'ease-out', fill: 'both' },
  ), duration);
}

try {
  const stills = await browser.newPage({ viewport });
  const shot = (name) => stills.screenshot({ path: resolve(out, name + '.png'), animations: 'disabled' });
  await wrap(stills, 'Same 32 prompts. Two loads.', 'Compare both runs on one elapsed-time ruler.', 'Block 3 · 64 recorded requests', 'cold');
  await stills.locator('#evidence').evaluate((details) => { details.open = false; });
  await shot('02-product');

  await wrap(stills, 'The cost of concurrency', '', 'Launch film', 'just-detail');
  await stills.evaluate(({ serial, parallel }) => {
    document.body.classList.add('cover');
    const proof = document.createElement('div');
    proof.className = 'cover-proof';
    proof.innerHTML = `<div><p>Concurrency 1</p><strong>${serial} ms</strong></div><div><p>Concurrency 4</p><strong>${parallel} ms</strong></div>`;
    const caption = document.createElement('p');
    caption.className = 'cover-caption';
    caption.textContent = 'First content · request #27 · Apple M4';
    const play = document.createElement('span');
    play.className = 'cover-play';
    play.textContent = '▶  60 sec';
    document.body.append(proof, caption, play);
  }, { serial: asNumber(firstContent(pairedRequest)), parallel: first });
  await shot('poster');

  await Promise.all([
    motionClip('01-question', async (page) => {
      await wrap(page, 'Where does the reply slow down?', 'One model. Two concurrency settings.', 'Playback of recorded arrivals', 'just-detail');
      await page.locator('#evidence').evaluate((details) => { details.open = false; });
      await page.locator('.detail-plot').evaluateAll((plots) => {
        for (const plot of plots) {
          plot.animate([{ clipPath: 'inset(0 99% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }],
            { duration: 1580, delay: 700, fill: 'both', easing: 'linear' });
        }
      });
      await page.waitForTimeout(5400);
    }),
    motionClip('03-drill', async (page) => {
      await wrap(page, 'From run to request.', 'Select the same prompt under both conditions.', 'Block 3 · matched prompts');
      await page.locator('#request').selectOption('26');
      await page.locator('#evidence').evaluate((details) => { details.open = false; });
      await page.waitForTimeout(1700);
      await pointer(page, page.locator('.run-segment[data-id="27"][data-concurrency="4"]'), { x: 490, y: 255 });
      await page.waitForTimeout(1900);
      await page.locator('.spot').evaluate((node) => { node.style.display = 'none'; });
      await page.locator('.inspection').evaluate((node) => node.animate(
        [{ transform: 'scale(1)' }, { transform: 'scale(1.025)' }],
        { duration: 1200, easing:'ease-in-out', fill:'both' },
      ));
      await page.waitForTimeout(4900);
    }),
    motionClip('04-event', async (page) => {
      await wrap(page, `The first content arrived at ${first} ms.`, `${missed} ms beyond the ${firstTarget} ms target for this request.`, 'Exact content event · request #27', 'just-detail');
      await page.locator('#evidence').evaluate((details) => { details.open = false; });
      await page.waitForTimeout(550);
      const firstPointer = await pointer(page, page.locator('#evidence summary [data-icon]'), { x: 427, y: 300 }, 630);
      await page.waitForTimeout(620);
      await pointer(page, page.getByRole('button', { name: /^First content,/ }).locator('span').nth(1), firstPointer, 880);
      await page.locator('.spot').evaluate((node) => { node.style.display = 'none'; });
      await page.waitForTimeout(6300);
    }),
  ]);

  const card = (metric, unit, emphasis = false) =>
    `<div><big class="${emphasis ? 'emphasis' : ''}">${metric}</big><small>${unit}</small></div>`;
  await Promise.all([
    motionClip('05-result', async (page) => {
      await slate(page, `<div class="eyebrow"><img src="./media/mark.svg" alt="">Inference Trace</div>
        <h1>More throughput. Fewer in time.</h1>
        <div class="trade">
          <article><h2>Concurrency 1</h2><p class="legendette">Output throughput</p>${card(asNumber(serial.throughput), 'tokens / s')}</article>
          <article><h2>Concurrency 4</h2><p class="legendette">Output throughput</p>${card(asNumber(parallel.throughput), 'tokens / s')}</article>
          <article class="target-pair" style="opacity:0"><p class="legendette">Met both latency targets</p>${card(`${serial.hits}/${serial.attempts}`, 'requests')}</article>
          <article class="target-pair" style="opacity:0"><p class="legendette">Met both latency targets</p>${card(`${parallel.hits}/${parallel.attempts}`, 'requests', true)}</article>
        </div>
        ${footer('250 ms first content · 3 s completion', '192 attempts · 0 errors')}`);
      await page.waitForTimeout(4250);
      for (const article of await page.locator('.target-pair').all()) await reveal(article, 520);
      await page.waitForTimeout(9450);
    }),
    motionClip('06-evidence', async (page) => {
      await slate(page, `<div class="eyebrow"><img src="./media/mark.svg" alt="">Inference Trace</div>
        <h1>Recompute it from the capture.</h1><p class="deck-note">The workload, original JSON and verifier ship together.</p>
        <div class="terminal"><strong>$</strong> node scripts/verify.mjs --table<br><br><span class="cli-result" style="display:inline-block;opacity:0">${summary}</span></div>
        <p class="stamp">Timing measured at the client as response events arrive.</p>
        ${footer('One host · three blocks · same prompts and output cap', 'Capture and method in the README')}`);
      await page.waitForTimeout(1200);
      await reveal(page.locator('.cli-result'));
      await page.waitForTimeout(7550);
    }),
    motionClip('07-close', async (page) => {
      await wrap(page, 'Open the trace.', 'Start with request #27, or import your own capture.', 'tyfuser.github.io/inference-trace', 'showcase');
      await page.locator('#evidence').evaluate((details) => { details.open = false; });
      await page.locator('#viewer').evaluate((node) => node.animate(
        [{ transform:'translateX(34px)', opacity:0.5 }, { transform:'translateX(0)', opacity:1 }],
        { duration:650, fill:'both', easing:'ease-out' },
      ));
      await page.waitForTimeout(9550);
    }),
  ]);

  const screenshot = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 });
  await screenshot.goto(origin + '#block=3&request=27&concurrency=4');
  await screenshot.locator('#viewer').waitFor();
  await screenshot.screenshot({ path: resolve(out, 'viewer-desktop.png'), animations: 'disabled' });
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2, hasTouch: true });
  await phone.goto(origin + '#block=3&request=27&concurrency=4');
  await phone.locator('#viewer').waitFor();
  await phone.screenshot({ path: resolve(out, 'viewer-mobile.png'), animations: 'disabled' });
} finally {
  await browser.close();
}
