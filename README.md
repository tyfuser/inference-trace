<p align="center">
  <img src="web/media/mark.svg" width="74" height="74" alt="">
</p>

<h1 align="center">Inference Trace</h1>

<p align="center">
  A profiler for streaming inference. Compare concurrency runs, then follow the result to individual response events.
</p>

<p align="center">
  <a href="https://tyfuser.github.io/inference-trace/">Live trace</a>
  · <a href="https://tyfuser.github.io/inference-trace/film.html">Film · 60s</a>
  · <a href="docs/methodology.md">Method</a>
</p>

<a href="https://tyfuser.github.io/inference-trace/film.html"><img src="web/media/film-poster.webp" width="100%" alt="Watch the one-minute film. Request 27 received first content at 83 ms with concurrency 1 and 276 ms with concurrency 4."></a>

## What changes when concurrency goes up?

On one Apple M4 running Qwen2.5-0.5B-Instruct through llama.cpp, moving from **1 to 4 requests in flight** increased aggregate output from **139 to 331 tokens/s**. At the same time, the number of requests that met **both** latency targets fell from **96/96 to 20/96**. All 192 requests completed. Every target miss came from waiting more than 250 ms for first content.

| Apple M4 recording | Concurrency 1 | Concurrency 4 |
| --- | ---: | ---: |
| Output tokens per second | 139.49 | 331.45 |
| First content, p95 | 114 ms | 276 ms |
| Met both latency targets | 96/96 | 20/96 |

The targets were 250 ms to first visible text and 3 s to stream completion. Both conditions used the same prompts and output cap over three blocks. See the [capture protocol and all metrics](docs/methodology.md).

## Inspect a request

[Open request #27 in block 3](https://tyfuser.github.io/inference-trace/#block=3&request=27&concurrency=4). The top tracks share a clock measured from the start of their separate runs. The linked view below lines up the same request ID at dispatch. Its first content arrived after **83 ms** at concurrency 1 and **276 ms** at concurrency 4. Select **First content** in the event inspector to place its timestamp on the track.

<picture>
  <source media="(max-width: 600px)" srcset="web/media/viewer-mobile.webp">
  <img src="web/media/viewer-desktop.webp" width="100%" alt="Inference Trace for request 27. Two recorded run overviews feed a common request-relative plot with a dashed 250 millisecond target.">
</picture>

Use the request picker or click a run mark. With a run mark focused, the arrow keys move between requests or switch its comparison lane. Export the selected event records, or download the complete capture. **Open capture** reads a local JSON file in the browser. Imported files stay on the device. The included sample runs without a model server.

## Capture your own run

Use Node 22 or newer and an endpoint that implements streaming OpenAI chat completions. Start [the pinned llama.cpp setup](docs/methodology.md#reproduce-on-apple-silicon) to reproduce the sample, or supply the URL and model of your own endpoint. An optional bearer token comes from `INFERENCE_TRACE_API_KEY`.

```sh
npm run bench -- --endpoint http://127.0.0.1:8080/v1/chat/completions \
  --model Qwen2.5-0.5B-Instruct --concurrency 1,4 --requests 32 --blocks 3 \
  --output captures/trace.json
node scripts/verify.mjs --table captures/trace.json
```

Open `captures/trace.json` in the hosted viewer or run `npm run build && npm start` for the local viewer. The capture keeps event times, content byte counts and server-reported usage. It omits prompts, generated text, endpoint URLs and credentials. Review any custom labels before sharing.

## How it works

| Layer | Implementation |
| --- | --- |
| Capture | Dependency-free Node client, monotonic clock, rotating closed-loop conditions and an incremental UTF-8/SSE parser. Includes failed attempts in the capture. |
| Contract | Versioned JSON with validation for event order, declared concurrency, text-stream termination and size. See [trace format](docs/trace-format.md). |
| Analysis | Shared metric code for the command line and browser. The verifier rebuilds all published statistics from the original [capture](web/data/m4.json). |
| Viewer | Static browser workspace with run-relative and request-relative scales, a linked event inspector, local import and JSON export. |

One SSE content event can carry multiple model tokens. The client can measure time to content and gaps between events. Server queue, prefill and decode require instrumentation at the server. These results describe a fixed closed-loop workload on one machine and two client settings.

## Development

```sh
npm ci
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

The browser check exercises cold load, keyboard and touch selection, exact per-request export, invalid import recovery and the bundled walkthrough. Report reproducible problems through [GitHub Issues](https://github.com/tyfuser/inference-trace/issues).

The bundled capture uses [llama.cpp](https://github.com/ggml-org/llama.cpp) and the [Qwen model](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF). The repository includes timing data and [the original film production scripts](docs/film.md). Model weights and third-party launch footage are distributed by their respective publishers.
