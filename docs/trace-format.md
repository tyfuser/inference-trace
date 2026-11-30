# Trace format

A capture is UTF-8 JSON with `schema: "inference-trace/1"`. The browser validates the envelope before changing the selected study. Times are monotonic milliseconds relative to that run’s observation window. Usage is the value reported by the endpoint, or null.

| Scope | Fields |
| --- | --- |
| Capture | `label`, ISO `capturedAt`, `model`, `protocol`, `runs` |
| Model | `name`, `revision`, `runtime`, `hardware`, `os`, `node` |
| Protocol | `workload`, `schedule` (closed-loop), `maxTokens`, `firstSloMs`, `finishSloMs`, plus runner provenance |
| Run | `id`, integer `block`, integer client `concurrency`, `requests` |
| Request | unique integer `id` within the run, `group`, `start`, `headers`, `events`, `done`, `end`, `inputTokens`, `outputTokens`, `finish`, `error` |

Event entries are pairs of `[elapsedMs, contentBytes]`. Equal receipt times can occur when several messages arrive in one read. A successful text request has response headers, at least one content event, a `length` or `stop` finish, and a `[DONE]` timestamp. Failed requests retain any earlier events. Unknown fields are allowed for additional provenance.

The viewer pairs requests by integer ID within a selected block. Reuse IDs only for the same input. Use the same conditions and input order in each block to make aggregates comparable. The bundled study does this automatically. Groups that differ across a pair are disclosed in the inspector.

A file is limited to 32 MiB, 60 runs, 256 requests per run and 500,000 content events total. The recorder validates its output against the same contract. Current errors include HTTP/transport/timeout failures, malformed or truncated SSE, unsupported finishes and event limits. Reported server usage is optional. Targets and charts remain available when usage is missing, and aggregate token throughput is left blank.

The event inspector’s **Events** export uses `schema: "inference-trace/request-v1"`. It includes the selected raw request and its capture, model, protocol, block and concurrency context. Use **Capture JSON** to save a file that the viewer can open again.
