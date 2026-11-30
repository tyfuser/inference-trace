import { icon } from './icons.mjs';
import { completion, eventLog, firstContent, longestGap, maxTraceBytes, summarize, validateTrace } from './trace.mjs';

const get = (id) => document.getElementById(id);
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const fixed = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const fmt = (value, unit = '', formatter = number) => value === null ? '—' : `${formatter.format(value)}${unit}`;
const ms = (value) => fmt(value, ' ms');
const idLabel = (id) => `#${String(id).padStart(2, '0')}`;
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const percent = (value, span) => Math.min(100, Math.max(0, value * 100 / span));
const option = (value, name) => `<option value="${value}">${name}</option>`;
const collate = (values) => [...new Set(values)].sort((a, b) => a - b);

let sample;
let loadVersion = 0;
let importing = false;
let state = { trace: null, isSample: false, block: 1, high: null, id: 1, active: null, all: false, event: null, eventKey: null };
let stats = new Map();
let currentRuns = [];
let requestIds = [];
let overviewMs = 0;
let activeRequest = null;

function flash(message, visible = false) {
  get('announce').textContent = message;
  get('notice').textContent = message;
  get('notice').hidden = !visible;
}

function deadline(protocol) {
  return `${number.format(protocol.firstSloMs)} ms first · ${decimal.format(protocol.finishSloMs / 1000)} s complete`;
}

function openTrace(trace, isSample) {
  const params = new URLSearchParams(isSample ? location.hash.slice(1) : '');
  const sortedBlocks = collate(trace.runs.map(({ block }) => block));
  state = {
    trace, isSample, block: Number(params.get('block')) || (isSample ? sortedBlocks.at(-1) : sortedBlocks[0]),
    high: Number(params.get('compare')) || null, id: Number(params.get('request')) || (isSample ? 27 : 1),
    active: Number(params.get('concurrency')) || null, all: false, event: null, eventKey: null,
  };
  if (!sortedBlocks.includes(state.block)) state.block = sortedBlocks[0];
  stats = new Map(collate(trace.runs.map(({ concurrency }) => concurrency)).map((concurrency) =>
    [concurrency, summarize(trace.runs.filter((run) => run.concurrency === concurrency), trace.protocol)]));
  get('block').innerHTML = sortedBlocks.map((block) => option(block, `Block ${block}`)).join('');
  get('block').value = state.block;
  get('pending').hidden = true;
  get('viewer').hidden = false;
  get('reset').hidden = isSample;
  get('share').hidden = !isSample;
  get('headline').textContent = isSample ? 'The cost of concurrency' : trace.label;
  get('source').textContent = isSample ? 'Recorded inference · Apple M4' : `Local capture · ${trace.model.hardware}`;
  get('model').textContent = `${trace.model.name} · ${trace.model.runtime}`;
  get('protocol').textContent = `${trace.protocol.workload} · ${deadline(trace.protocol)} · ${trace.runs.length} recorded runs`;
  updateRuns();
}

function updateRuns() {
  const inBlock = state.trace.runs.filter((run) => run.block === state.block).sort((a, b) => a.concurrency - b.concurrency);
  const baseline = inBlock[0];
  const alternatives = inBlock.slice(1);
  const matched = alternatives.find((run) => run.concurrency === state.high) ?? alternatives[0];
  state.high = matched?.concurrency ?? null;
  currentRuns = matched ? [baseline, matched] : [baseline];
  get('pair').innerHTML = alternatives.length
    ? alternatives.map((run) => option(run.concurrency, `${baseline.concurrency} vs ${run.concurrency} concurrent`)).join('')
    : option(baseline.concurrency, `${baseline.concurrency} concurrent`);
  get('pair').value = state.high ?? baseline.concurrency;
  get('pair-control').hidden = alternatives.length < 2;
  get('pair').disabled = alternatives.length < 2;
  get('run-count').textContent = `${currentRuns.reduce((count, run) => count + run.requests.length, 0)} requests in block`;
  requestIds = collate(currentRuns.flatMap((run) => run.requests.map(({ id }) => id)));
  if (!requestIds.includes(state.id)) state.id = requestIds[0];
  get('request').innerHTML = requestIds.map((id) => option(id, `Inspect ${idLabel(id)}`)).join('');
  get('block').value = state.block;
  renderMetrics();
  renderSelection();
}

function renderMetrics() {
  const summaries = currentRuns.map((run) => stats.get(run.concurrency));
  const footerRows = [
    ['Met both targets', (metrics) => `${metrics.hits} / ${metrics.attempts}`],
    ['Output throughput', (metrics) => fmt(metrics.throughput, ' tok/s', fixed)],
    ['Target goodput', (metrics) => fmt(metrics.goodput, ' req/s', fixed)],
    ['First content · p50', (metrics) => ms(metrics.first50)],
    ['First content · p95', (metrics) => ms(metrics.first95)],
    ['Stream completion · p95', (metrics) => ms(metrics.completion95)],
    ['Failed attempts', (metrics) => fmt(metrics.failures)],
  ];
  get('metrics').innerHTML = `<thead><tr><th scope="col">Metric</th>${currentRuns.map((run) => `<th scope="col">Concurrency ${run.concurrency}</th>`).join('')}</tr></thead>
    <tbody>${footerRows.map(([label, project]) => `<tr><th scope="row" class="metric-label">${label}</th>${summaries.map((metrics) => `<td>${project(metrics)}</td>`).join('')}</tr>`).join('')}</tbody>`;
  const counts = summaries.map((metrics, index) => `<span class="stat-cohort ${index ? 'right-value' : ''}">${metrics.hits}/${metrics.attempts}<small>Concurrency ${currentRuns[index].concurrency}</small></span>`);
  get('headline-stat').innerHTML = `<div class="stat-label">Met both targets <small>· ${deadline(state.trace.protocol)}</small></div>
    <div class="stat-numbers">${counts.join('<span class="stat-arrow" aria-label="versus">→</span>')}</div>
    <div class="count-context">Across all blocks</div>`;
}

function grid(maximum, goal) {
  const ideal = maximum / goal;
  const scale = 10 ** Math.floor(Math.log10(ideal));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * scale).find((n) => n >= ideal);
  return { maximum: Math.ceil(maximum / step) * step, step };
}

function axis(maximum, step, units) {
  const count = Math.round(maximum / step);
  const ticks = Array.from({ length: count + 1 }, (_, index) => {
    const value = index * step;
    const position = index / count * 100;
    const label = units === 'ms' ? `${decimal.format(value)} ms` : `${decimal.format(value / 1000)} s`;
    const edge = index === 0 ? 'is-edge' : index === count ? 'is-end' : '';
    return `<span class="${edge}" style="left:${position}%">${label}</span><i style="left:${position}%"></i>`;
  });
  return ticks.join('');
}

function requestName(row, run) {
  const timing = firstContent(row) === null ? 'No content' : `${ms(firstContent(row))} to first content`;
  return `Request ${idLabel(row.id)}, concurrency ${run.concurrency}, ${row.error ? 'failed' : timing}`;
}

function areNarrow() {
  return matchMedia('(max-width: 680px)').matches;
}

function renderOverview() {
  const scale = grid(Math.max(10, ...currentRuns.flatMap((run) => run.requests.map(({ end }) => end))), areNarrow() ? 3 : 7);
  overviewMs = scale.maximum;
  get('ruler').innerHTML = axis(scale.maximum, scale.step, 's');
  get('run-tracks').innerHTML = currentRuns.map((run) => {
    const lastEnds = [];
    const tracks = [...run.requests].sort((left, right) => left.start - right.start || left.id - right.id).map((row) => {
      let lane = lastEnds.findIndex((end) => end <= row.start);
      if (lane === -1) lane = lastEnds.length;
      lastEnds[lane] = row.end;
      return { row, lane };
    });
    const chosen = run.requests.find(({ id }) => id === state.id);
    const base = `<div class="track-meta"><strong>Concurrency ${run.concurrency}</strong><span>${decimal.format(Math.max(...run.requests.map(({ end }) => end)) / 1000)} s</span></div>`;
    const bars = tracks.map(({ row, lane }) => {
      const selected = row.id === state.id && run.concurrency === state.active;
      const paired = row.id === state.id && !selected;
      const length = row.end - row.start;
      const start = percent(row.start, scale.maximum);
      const waiting = row.events.length && length > 0 ? percent(firstContent(row), length) : 100;
      const mode = selected ? 'is-selected' : paired ? 'is-paired' : '';
      return `<button type="button" class="run-segment ${mode} ${row.error ? 'is-failed' : ''}" tabindex="${selected ? 0 : -1}" data-id="${row.id}" data-concurrency="${run.concurrency}" aria-label="${requestName(row, run)}" title="${requestName(row, run)}" style="--lane:${lane};--start:${start}%;--length:${percent(length, scale.maximum)}%;--first:${waiting}%"><i aria-hidden="true"></i></button>`;
    }).join('');
    return `<div class="run-track">${base}
      <div class="plot run-plot ${lastEnds.length === 1 ? 'single' : ''}" style="--lanes:${lastEnds.length};--grid-step:${percent(scale.step, scale.maximum)}%;">
        ${chosen ? `<i class="chart-dispatch" style="--dispatch:${percent(chosen.start, scale.maximum)}%"></i>` : ''}${bars}
      </div></div>`;
  }).join('');
  renderConnector();
}

function renderConnector() {
  const stage = document.querySelector('.connection');
  const plot = get('run-tracks').querySelector('.run-plot');
  if (!plot || !activeRequest || !overviewMs) return;
  const stageBounds = stage.getBoundingClientRect();
  const plotBounds = plot.getBoundingClientRect();
  if (stageBounds.width === 0) return;
  const relative = (fraction) => (plotBounds.left - stageBounds.left + plotBounds.width * fraction) * 1000 / stageBounds.width;
  const start = relative(activeRequest.start / overviewMs);
  const end = Math.max(start + 7, relative(activeRequest.end / overviewMs));
  const left = relative(0);
  const right = relative(1);
  get('connector-fill').setAttribute('d', `M${start} 0H${end}L${right} 38H${left}Z`);
  get('connector-line').setAttribute('d', `M${start} 0L${left} 38M${end} 0L${right} 38`);
}

function renderDetails() {
  const requests = currentRuns.map((run) => ({ run, entry: run.requests.find(({ id }) => id === state.id) }));
  const scale = grid(Math.max(10, ...requests.map(({ entry }) => entry ? entry.end - entry.start : 0)), areNarrow() ? 3 : 7);
  const target = state.trace.protocol.firstSloMs;
  const focusKey = document.activeElement?.dataset.pick;
  const axisMarkup = `<div class="ruler-grid"><span class="axis-label">Since request</span><div class="ruler">${axis(scale.maximum, scale.step, 'ms')}</div></div>`;
  get('request-tracks').innerHTML = axisMarkup + requests.map(({ run, entry }) => {
    const selected = run.concurrency === state.active;
    if (!entry) {
      return `<div class="detail-row"><div class="track-meta"><strong>Concurrency ${run.concurrency}</strong><span>No match</span></div></div>`;
    }
    const gap = selected ? longestGap(entry) : null;
    const x = (time) => percent(time - entry.start, scale.maximum) * 10;
    const first = entry.events.length ? x(entry.events[0][0]) : x(entry.end);
    const done = x(entry.done ?? entry.end);
    const events = entry.events.map(([time]) => `M${x(time).toFixed(2)} 11v24`).join('');
    const label = entry.error ? 'Failed' : ms(firstContent(entry));
    const thresholdX = percent(target, scale.maximum);
    const cursor = selected && state.event !== null ? x(state.event) : null;
    const contentStart = entry.events.length ? `<rect class="during-content" x="${first}" y="12" width="${Math.max(0, done - first)}" height="22"/>` : '';
    const latest = entry.error ? 'failed-stamp' : 'done-stamp';
    return `<div class="detail-row ${selected ? 'selected' : ''}">
      <div class="track-meta"><button type="button" class="detail-pick" data-pick="${run.concurrency}" aria-pressed="${selected}">Concurrency ${run.concurrency}<span>${label} · first</span></button></div>
      <div class="plot detail-plot" aria-label="${requestName(entry, run)}" role="img" style="--grid-step:${percent(scale.step, scale.maximum)}%;">
        ${selected && thresholdX < 96 ? `<span class="threshold-label" style="--left:${thresholdX}%">${ms(target)} target</span>` : ''}
        <svg viewBox="0 0 1000 46" preserveAspectRatio="none" aria-hidden="true">
          <rect class="before-first" x="0" y="12" width="${first}" height="22"/>${contentStart}
          ${thresholdX < 100 ? `<path class="limit" d="M${thresholdX * 10} 0v46"/>` : ''}
          <path class="stamps" d="${events}" />
          ${gap ? `<path class="gap-highlight" d="M${x(gap.from)} 39v3H${x(gap.to)}v-3"/>` : ''}
          <path class="${latest}" d="M${done} 8v30"/>
          <path id="cursor-${run.concurrency}" class="focus-guide" d="${cursor === null ? '' : `M${cursor} 3v40`}"/>
        </svg>
      </div></div>`;
  }).join('');
  get('request-tracks').dataset.scale = scale.maximum;
  if (focusKey) get('request-tracks').querySelector(`[data-pick="${focusKey}"]`)?.focus({ preventScroll: true });
}

function renderEvidence() {
  const request = activeRequest;
  const first = firstContent(request);
  const end = completion(request);
  const { firstSloMs, finishSloMs } = state.trace.protocol;
  const late = first !== null && first > firstSloMs;
  const incomplete = end !== null && end > finishSloMs;
  const outcome = request.error
    ? `<strong>Failed</strong> · ${esc(request.error)}`
    : late ? `<strong>Missed first-content target</strong> by ${ms(first - firstSloMs)}`
      : incomplete ? `<strong>Missed completion target</strong> by ${ms(end - finishSloMs)}`
        : 'Met both latency targets';
  get('signal').innerHTML = `<span class="secondary">Time to first content</span><strong class="signal-header">${ms(first)}</strong>
    <p class="signal-status">${outcome}</p>
    <p class="signal-extra">${ms(end)} to complete · ${request.outputTokens === null ? 'Output usage unavailable' : `${number.format(request.outputTokens)} output tokens`}</p>`;
  get('selected-run').textContent = `Concurrency ${state.active}`;
  const log = eventLog(request).map((entry, key) => ({ ...entry, key }));
  const gap = longestGap(request);
  const rows = state.all ? log : log.filter((item) => item.sequence === undefined || item.sequence === 0
    || (gap && [gap.index - 1, gap.index].includes(item.sequence)));
  get('all-events').textContent = state.all ? 'Show key events' : 'Show all events';
  get('all-events').setAttribute('aria-pressed', String(state.all));
  get('all-events').hidden = !state.all && log.length === rows.length;
  get('log-count').textContent = state.all ? `${log.length} events` : `${rows.length} of ${log.length} events`;
  get('event-table').innerHTML = rows.map((entry) => {
    const highlighted = gap && entry.sequence === gap.index;
    const selected = entry.key === state.eventKey;
    const detail = highlighted ? `${entry.detail} · ${fmt(gap.ms, ' ms gap', decimal)}` : entry.detail || '—';
    const name = `${entry.name}, ${fmt(entry.time - request.start, ' ms', decimal)}, ${detail}`;
    return `<tr class="event-row"><td colspan="3"><button type="button" class="event-button ${selected ? 'is-current' : ''}" aria-pressed="${selected}" aria-label="${esc(name)}" data-time="${entry.time}" data-key="${entry.key}"><span>${fmt(entry.time - request.start, ' ms', decimal)}</span><span>${esc(entry.name)}</span><span class="${highlighted ? 'event-gap' : ''}">${esc(detail)}</span></button></td></tr>`;
  }).join('');
}

function renderSelection() {
  const sources = currentRuns.filter((run) => run.requests.some(({ id }) => id === state.id));
  const source = sources.find((run) => run.concurrency === state.active) ?? sources.at(-1);
  state.active = source.concurrency;
  activeRequest = source.requests.find(({ id }) => id === state.id);
  get('request').value = String(state.id);
  const index = requestIds.indexOf(state.id);
  get('prev').disabled = index === 0;
  get('next').disabled = index === requestIds.length - 1;
  get('request-title').textContent = `Request ${idLabel(state.id)}`;
  get('zoom-label').textContent = `Inspect ${idLabel(state.id)}`;
  const groups = sources.map((run) => run.requests.find(({ id }) => id === state.id).group);
  const grouping = new Set(groups).size === 1 ? `${activeRequest.group} prompt` : 'Prompt groups differ';
  get('request-group').textContent = `Block ${state.block} · ${grouping}`;
  renderOverview();
  renderDetails();
  renderEvidence();
}

function choose(id, active = state.active) {
  state.id = id;
  state.active = active;
  state.event = null;
  state.eventKey = null;
  state.all = false;
  renderSelection();
  get('announce').textContent = requestName(activeRequest, { concurrency: state.active });
}

function saveJSON(data, name, indent = 0) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, indent) + '\n'], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

get('import').addEventListener('click', () => get('file').click());
get('file').addEventListener('change', async () => {
  const file = get('file').files[0];
  get('file').value = '';
  if (!file) return;
  const version = ++loadVersion;
  importing = true;
  try {
    if (file.size > maxTraceBytes) throw new Error('Choose a capture smaller than 32 MiB.');
    const text = await file.text();
    let imported;
    try { imported = JSON.parse(text); } catch { throw new Error('This file is not valid JSON.'); }
    const trace = validateTrace(imported);
    if (version !== loadVersion) return;
    openTrace(trace, false);
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    flash('Local capture opened.');
  } catch (error) {
    if (version === loadVersion) {
      if (!state.trace && sample) openTrace(sample, true);
      flash(error.message, true);
    }
  } finally {
    if (version === loadVersion) importing = false;
  }
});
get('reset').addEventListener('click', () => {
  if (!sample) return;
  loadVersion++;
  importing = false;
  openTrace(sample, true);
  flash('Sample restored.');
});
get('block').addEventListener('change', (event) => {
  state.block = Number(event.target.value);
  state.event = null;
  state.eventKey = null;
  state.all = false;
  updateRuns();
});
get('pair').addEventListener('change', (event) => {
  state.high = Number(event.target.value);
  state.active = state.high;
  state.event = null;
  state.eventKey = null;
  state.all = false;
  updateRuns();
});
get('request').addEventListener('change', (event) => choose(Number(event.target.value)));
get('prev').addEventListener('click', () => choose(requestIds[requestIds.indexOf(state.id) - 1]));
get('next').addEventListener('click', () => choose(requestIds[requestIds.indexOf(state.id) + 1]));
get('run-tracks').addEventListener('click', ({ target }) => {
  const button = target.closest('[data-id]');
  if (button) choose(Number(button.dataset.id), Number(button.dataset.concurrency));
});
get('run-tracks').addEventListener('keydown', (event) => {
  if (!event.target.matches('button[data-id]')) return;
  const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
  if (!keys.includes(event.key)) return;
  event.preventDefault();
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    const index = currentRuns.findIndex(({ concurrency }) => concurrency === state.active);
    const next = currentRuns[index + (event.key === 'ArrowUp' ? -1 : 1)];
    if (next?.requests.some(({ id }) => id === state.id)) choose(state.id, next.concurrency);
  } else {
    const ids = collate(currentRuns.find(({ concurrency }) => concurrency === state.active).requests.map(({ id }) => id));
    const next = ids[ids.indexOf(state.id) + (event.key === 'ArrowLeft' ? -1 : 1)];
    if (next) choose(next);
  }
  get('run-tracks').querySelector('.is-selected')?.focus({ preventScroll: true });
});
get('request-tracks').addEventListener('click', ({ target }) => {
  const button = target.closest('[data-pick]');
  if (button) choose(state.id, Number(button.dataset.pick));
});
get('event-table').addEventListener('click', ({ target }) => {
  const button = target.closest('[data-time]');
  if (!button) return;
  state.event = Number(button.dataset.time);
  state.eventKey = Number(button.dataset.key);
  get('event-table').querySelector('.is-current')?.setAttribute('aria-pressed', 'false');
  get('event-table').querySelector('.is-current')?.classList.remove('is-current');
  button.classList.add('is-current');
  button.setAttribute('aria-pressed', 'true');
  const x = percent(state.event - activeRequest.start, Number(get('request-tracks').dataset.scale)) * 10;
  get(`cursor-${state.active}`).setAttribute('d', `M${x} 3v40`);
});
get('all-events').addEventListener('click', () => {
  state.all = !state.all;
  renderEvidence();
});
get('export-events').addEventListener('click', () => {
  saveJSON({ schema: 'inference-trace/request-v1', capture: state.trace.label, model: state.trace.model,
    block: state.block, concurrency: state.active, protocol: state.trace.protocol, request: activeRequest },
  `block-${state.block}-concurrency-${state.active}-request-${state.id}.json`);
});
get('download').addEventListener('click', () => saveJSON(state.trace, 'inference-trace.json'));
get('share').addEventListener('click', async () => {
  const params = new URLSearchParams({ block: state.block, compare: state.high ?? '', request: state.id, concurrency: state.active });
  const url = new URL(location.href);
  url.hash = params;
  history.replaceState(null, '', url);
  try {
    await navigator.clipboard.writeText(url.href);
    const button = get('share');
    button.setAttribute('aria-label', 'Link copied');
    setTimeout(() => button.setAttribute('aria-label', 'Copy link to selection'), 1800);
    flash('Selection link copied.');
  } catch {
    flash('Selection link is in the address bar.', true);
  }
});
window.addEventListener('hashchange', () => {
  if (state.isSample && sample) openTrace(sample, true);
});
let layout = areNarrow();
new ResizeObserver(() => {
  if (!state.trace) return;
  const narrow = areNarrow();
  if (narrow !== layout) {
    layout = narrow;
    renderOverview();
    renderDetails();
  }
  renderConnector();
}).observe(get('viewer'));

async function loadExample() {
  try {
    const response = await fetch(new URL('./data/m4.json', import.meta.url));
    if (!response.ok) throw new Error('Sample not available.');
    sample = validateTrace(await response.json());
    if (!state.trace && !importing) openTrace(sample, true);
  } catch {
    if (!state.trace) get('pending').textContent = 'The sample could not load. Open a capture to continue.';
  }
}

loadExample();
