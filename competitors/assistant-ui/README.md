# assistant-ui functional profile

This independent npm project renders the upstream virtualized Thread example with `@assistant-ui/react@0.15.40` and
`@assistant-ui/react-markdown@0.14.27`. It uses React 19.3.1 and a custom
`ChatModelAdapter` through `useLocalRuntime`; it does not use the AI SDK runtime.

The copied component closure, Base UI registry components, default template theme,
and upstream license are pinned to commit
`ff654d8156680b839774296ef644b57ab1078425`. The files listed in the source manifest remain byte-for-byte upstream. `source-manifest.json` records upstream paths, immutable URLs, and SHA-256
hashes. Source tests check the hashes and completeness of local imports.

The active renderer follows assistant-ui's [virtualized Thread example](https://github.com/assistant-ui/assistant-ui/blob/0e5ccdac1bbe09f2b6d3acabfc10bcc8469e4ca5/examples/with-virtualized-thread/app/VirtualizedThread.tsx). It virtualizes whole messages with TanStack Virtual and renders each mounted message through the public SDK MessageByIndex primitive, follows the bottom during streaming, and exposes a return control after scrolling away. Local data attributes identify the viewport, composer and rendered prose for observation. Historical all-mounted, top-anchored results describe the previous renderer.

The root comparison server serves this project's production `dist`, `/context`,
and `/stream/ui`. The context is parsed before mounting and contains only history,
identities, workload parameters, and digests. The adapter reads actual SSE deltas
and publishes cumulative text to LocalRuntime at most once every 200 ms while streaming, then immediately flushes the complete text at EOF. It neither imports expected future
text nor validates completion by substituting a fixture array.

The public bridge reads `runtime.thread.getState()`. A once-only
`runtime.thread.startRun({ parentId: lastUserId })` creates a continuation without
appending a user. The generated assistant ID remains unchanged. Because the public
`startRun` API returns void, `waitForRun` is explicitly a
`public-runtime-state-transition` promise. It rejects on incomplete/error or
cancellation statuses. Source reader rejection is separately retained, exposed as
documented SDK error status, and awaited during cleanup; cleanup cancels the public
run and owned reader before unmounting.

For an explicit matrix-v3/schema2 context, one bridge-lifetime public subscription
retains the actual thread snapshot and also observes the original transition.
`readProgress()` checks only actual count, the final-user boundary, and the current
assistant's native identity, status and text-part lengths. It neither traverses
history nor reconstructs response text. `readResponse()` projects only that actual
assistant; full `read()` still validates all SDK prose at bookends. Start builds
the historical ID set once. These are wrapper access bounds: the pinned SDK's
snapshot synchronization and repository refresh can still traverse history, and
the added subscription has notification overhead. Current-response validation is
proportional to its part count. Context loading uses bulk `Response.text()` and the
explicit protocol header to select the shared preparse limit. Schema1 retains its
original transition path. Cleanup attempts cancellation, original source drain,
transition settlement, unsubscription and unmount even after a cleanup error.

Use Node 24.20.0 and npm 11.19.0 from this directory:

```sh
npm ci --workspaces=false --ignore-scripts
npm test
npm run build
```

The package has an independent lockfile and node_modules. Build verification checks
physical dependency roots, exact direct pins, lock integrity, external symlinks,
and every bundled node_modules module. Strict consumer type checking uses the
installed public APIs with `skipLibCheck: false`. Tests cover SSE framing, original
reader errors and cancellation, public completion/error transitions, duplicate
start, disposal, source provenance, dependency isolation, and a mounted installed
SDK history/error scenario. Vite's large-chunk advisory is retained; it does not
authorize a performance claim. Browser correctness is checked by the root runner.

This profile is a functional comparison surface. It makes no FPS, latency, ranking,
or full benchmark-matrix claim.
