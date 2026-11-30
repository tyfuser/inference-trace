# Capture protocol

The bundled study compares two **client** concurrency settings against one warmed model server. The workload is closed-loop. Each worker sends another request only after its prior request returns. This experiment holds the model, host, prompt sequence, server slots and output cap fixed. It tests these two settings and this fixture on one machine.

## Reproduce on Apple silicon

1. Download the arm64 artifact from [llama.cpp b12859](https://github.com/ggml-org/llama.cpp/releases/tag/b12859), commit `aa631e031`, and the pinned [Qwen2.5-0.5B-Instruct Q4_K_M](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/blob/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf). Check SHA-256 before extracting or loading either file.

   | File | SHA-256 |
   | --- | --- |
   | llama-b12859-bin-macos-arm64.tar.gz | `9b707737264d11dc6dac579734dc69549a893783a478f0e18f799dc79a4be6c4` |
   | qwen2.5-0.5b-instruct-q4_k_m.gguf | `74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db` |
2. Start the service on loopback. Four server slots each have 2,048 context positions. The Metal build is asked to offload all layers. The capture used an Apple M4 with 24 GiB unified memory and Darwin 25.6.0 arm64.

   ```sh
   ./llama-b12859/llama-server --model ./qwen2.5-0.5b-instruct-q4_k_m.gguf \
     --alias Qwen2.5-0.5B-Instruct --host 127.0.0.1 --port 18769 \
     --parallel 4 --ctx-size 8192 --n-gpu-layers all --no-cache-prompt \
     --log-timestamps --no-webui
   ```
3. Run the capture using Node 22 or newer. On other OpenAI-compatible endpoints omit `--llama-cpp`. Set `INFERENCE_TRACE_API_KEY` in the environment if the endpoint requires a bearer token, and adjust `--model` accordingly.

   ```sh
   npm run bench -- --endpoint http://127.0.0.1:18769/v1/chat/completions \
     --llama-cpp --runtime 'llama.cpp b12859 · Metal' \
     --revision '9217f5db79a29953eb74d5343926648285ec7e67 / Q4_K_M' \
     --label 'M4 concurrency study' --model 'Qwen2.5-0.5B-Instruct' \
     --hardware 'Apple M4 · 24 GiB' --requests 32 --blocks 3 --tokens 80 \
     --output captures/m4.json
   node scripts/verify.mjs captures/m4.json
   ```

## Workload and decision rule

Two serial warm-ups are excluded. Three blocks use the same ordered list of 32 original prompts, with client settings ordered 1–4, 4–1 and 1–4. Prompt usage ranges from 62 to 328 tokens. Each completed response in the bundled capture has 80 output tokens and ends at the cap. The runner requests temperature 0, seed 42 for llama.cpp and no EOS termination or prompt cache. The [workload source](../examples/workload.mjs) is versioned. The bundled capture has 194 server completions including 2 warm-ups, and none were truncated at the context limit.

The example latency targets were chosen before measurement: first nonempty text content at or before 250 ms and stream completion at or before 3 seconds. Both have to hold. Eligibility always uses all attempted requests. Runs count as separate observation windows, and throughput divides summed work by the sum of those windows. Exit status 2 from the capture CLI means the JSON was written and one or more measured attempts failed. A warm-up failure ends the capture before measurement.

| Observed in the bundled capture | Concurrency 1 | Concurrency 4 |
| --- | ---: | ---: |
| Successful / attempted | 96 / 96 | 96 / 96 |
| First visible content, p50 | 54 ms | 263 ms |
| First visible content, p95 | 114 ms | 276 ms |
| Stream completion, p95 | 626 ms | 1,012 ms |
| Aggregate completed output | 139.49 tok/s | 331.45 tok/s |
| Requests meeting both targets | 96 / 96 | 20 / 96 |
| Requests meeting both targets per second | 1.74 | 0.86 |

The three concurrency-4 blocks met both targets for 10, 0 and 10 requests out of 32, respectively. Every miss came from the first-content target. The result favors concurrency 1 for these tested latency targets and concurrency 4 for aggregate token throughput. Each setting has 96 observations on one model, one host and one workload. Measure other client limits and your own arrivals before applying this result.

## Clock and event boundaries

- **Request start** is the client’s monotonic timestamp before calling fetch. **Headers** records when Fetch returned HTTP headers.
- **First content** is the first SSE message containing a nonempty assistant content delta. Role, reasoning, usage and finish-only messages do not count. Each recorded content event contains the receipt timestamp and UTF-8 byte length. Several SSE messages may arrive together. One SSE message can carry more than one model token.
- **Stream completion** is reception of the SSE `[DONE]` event. **Attempt end** is the client finalization timestamp. A missing terminator, finish reason or text, along with a transport error, timeout or HTTP error, marks a failed attempt.
- Percentiles use nearest rank over complete attempts. Failed attempts count against the service targets. The output throughput denominator includes time spent on failed attempts, and its numerator is summed completion usage for successful attempts. Throughput is omitted if a successful attempt lacks reported usage.
- Client timestamps reflect all elapsed costs along the request path. Server queue, prefill, decode, network and parsing are not separated. The starting timestamp in each run is independent, and a matched request comparison aligns elapsed time since dispatch.

The source is available at [web/data/m4.json](../web/data/m4.json). Its SHA-256 is `c915afb9d930b30a5f317960f5e3c46535087c59f35f98c69175f9c0280a7ecd`. The capture excludes URLs, authorization headers, prompts and generated content. Run and model labels are user-supplied. Inspect them before distributing a capture.
