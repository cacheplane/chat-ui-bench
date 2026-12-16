# Threadplane history diagnostics

This opt-in consumer tests the production Angular build with either all messages mounted (`full`) or the experimental provider (`measured`). Both use the experimental navigation directive. The app loads the repository's long-thread fixtures through the existing replay transport. The stock app, locks and scoring rules are untouched.

These are correctness checks. Event delivery pauses at checkpoints. The browser reads geometry and waits for rendering. Do not put these runs on a timing leaderboard.

## Build

Use Node 24, npm 11 and a Threadplane checkout with installed dependencies. The SDK must include both experimental exports. The version printed by a local build alone cannot establish which changes it contains.

```sh
SDK="$HOME/repos/angular-agent-framework"
OUT="$(mktemp -d)/history"
T=tools/threadplane-history
(cd "$SDK" && NX_DAEMON=false node_modules/.bin/nx run-many -t build -p core content telemetry a2ui langgraph angular --parallel=2)
node --test "$T/rows.node.mjs"
node "$T/prepare.mjs" "$OUT" "$SDK"
node "$T/build.mjs" "$OUT"
"$OUT/node_modules/.bin/playwright" install chromium firefox webkit
```

Preparation requires a new directory. It packs the six built libraries, installs inside that directory and records package digests, revisions, tracked library changes and a lock digest in `inputs.json`. Keep the lockfile and packages with the results. Use a separate output directory after changing the SDK. For changes only to the diagnostic Angular sources, repeat the build step. To use a different installed Playwright and its matching browser binaries, set `BROWSER_PACKAGE` to the absolute path of that Playwright package.

## Run

```sh
node "$T/check.mjs" "$OUT" matrix chromium 10000 both
BURST=1 node "$T/check.mjs" "$OUT" matrix chromium 100 both
node "$T/check.mjs" "$OUT" stress chromium 10000 both
node "$T/check.mjs" "$OUT" access chromium 100 both
```

The last arguments select the engine, history size (100, 1000 or 10000) and renderer (`full`, `measured` or `both`). Each run binds an ephemeral loopback port. Results go to standard output. A failed assertion, browser error, accessibility violation or scroll deviation over two CSS pixels fails the run.

- **Matrix** uses seed 1, 512-byte history messages, 200 deltas and a 6,400-byte response. It checks the SDK promise, ordered event receipts, runtime history, mounted identities, visible response prose and final position. History validation runs at load and completion, outside token delivery. During follow it samples the bottom gap after deltas 1, 25, 50, 75, 100, 125, 150, 175 and 200. For reading it sends a real upward wheel gesture after the response starts, tracks the first visible history row, then activates the native return button. The normal mode uses the fixture interval between events within a checkpoint. Burst mode sends a whole checkpoint at once. Neither observes every frame.
- **Stress** changes the middle message to Markdown with code, races 33 navigation requests while streaming, changes width from 1280 to 390 to 1024 to 1280, inserts and removes a 460-pixel block, revisits evicted rows and returns to the response. It checks focus, visibility, stale jumps, receipt order and the mounted window.
- **Access** checks the Conversation region, focus and row text, and verifies that the status is empty during streaming and reads “Response complete.” after completion. Measured mode additionally checks keyboard traversal across windows and absolute list positions. The final state gets an axe scan for WCAG 2.0 and 2.1 A and AA rules. This cannot establish spoken output or WCAG conformance.

### Listening pass

With a screen reader running in a dedicated test session, use `LISTEN=1 node "$T/check.mjs" "$OUT" access chromium 100 measured`. This opens a visible browser, substitutes short numbered messages and pauses for four seconds between focus checks. It does not change system settings. Record screen reader, browser, OS, navigation mode and actual phrases. Verify the Conversation instructions, role, speaker, marker and absolute position across row eviction, End at 100, Arrow Up at 99, and a single completion announcement without token chatter. Repeat with VoiceOver and NVDA. Separately try browse mode and manual Tab traversal. Report any skipped or repeated items even when the automated checks pass.

## Real LangGraph transport

Use an isolated Python environment with the LangGraph dev CLI. The tested versions were langgraph 1.1.10, langgraph-api 0.8.7, langgraph-cli 0.4.25 and langchain-core 1.3.3. The graph uses an in-process deterministic chat model. No provider credentials are needed. Run the server from a fresh directory to keep checkpoint files out of the checkout.

```sh
mkdir "$OUT/python"
cp "$T/graph.py" "$T/langgraph.json" "$OUT/python/"
(cd "$OUT/python" && LANGSMITH_TRACING=false LANGGRAPH_CLI_NO_ANALYTICS=1 langgraph dev --host 127.0.0.1 --port 20247 --no-browser --no-reload)
```

In a separate shell with the same output path, run `node tools/threadplane-history/check.mjs "$OUT" live chromium 1000 both`. The runner creates a new thread for each renderer, seeds history through the state API and checks partial delivery, editor keyboard behavior, edit submission, previous and next branches, regeneration and reload with stable IDs. Stop the local server after the run. Use only a disposable local test graph on port 20247.
