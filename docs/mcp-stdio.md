# Pass Connect: local synthetic MCP

The published experimental package [`@fundlix/pass@0.1.0-alpha.2`](https://www.npmjs.com/package/@fundlix/pass/v/0.1.0-alpha.2) (npm `next`, with `latest` still alpha.1 as of 2027-01-01) exposes the synthetic SDK, `fundlix-pass` CLI and `fundlix-pass-mcp` local process. All three use the same record service. The [alpha.2 release](https://github.com/hpoenixf/fundlix-pass/releases/tag/v0.1.0-alpha.2) also ships the separate native private-memory CLI/adapter generator; this guide is only for the synthetic stdio contract for [#3](https://github.com/hpoenixf/fundlix-pass/issues/3). Publication is independent of specific client qualification, production integration, full MCP implementation or real account authorization. See the [native hosts guide](private-hosts.md) for the separately published 1.2.2 native adapters.

## Explicit one-record opt-in

The local operator selects an existing synthetic vault, its owner, one member and an exact record UUID. The process may return only that record's current active revision. Launch it only for a local trusted client authorized to receive that fixture; closing the process ends this selection. The process does not discover a vault or pick a default owner, expand its selected scope, use a remote URL, or configure clients automatically.

```sh
# Local source tree; installed-package checks below exercise the same entrypoint.
node src/mcp/stdio.mjs --synthetic --vault ./demo-pass --owner fixture-owner-demo \
  --member fixture-member-main --record RECORD_UUID
```

Replace `RECORD_UUID` with a selected active fixture record ID from the existing CLI read/create receipt. The installed executable is `fundlix-pass-mcp` with exactly those arguments. No separate application, daemon, listening port, credential, build/compiler or container. This synthetic profile's key derivation is publicly known and **must not protect real information**. There is no OS security or client identity attestation beyond the existing synthetic local binding.

This opt-in is a live grant to the selected record identity, not just the initial revision; later active updates are visible while that client process remains authorized. For a one-time handoff of reviewed exact current memory revisions, use the separate [manual startup briefing](records-and-sync.md#manual-cross-agent-startup-briefing) instead. Launch only for a client that needs this record, stop the process to end future reads, and reselect deliberately for another client. Closing or tombstoning is not a way to erase copies a client previously received. The local fixture does not attest a particular vendor identity or authenticate a remote client.

The process refuses nonexistent, foreign, or deleted selections before starting protocol operations. After startup it checks the current record via the original service on each call; a later tombstone or store read failure is not replaced by stale data. It never exposes old revisions, list/search, writes, imports, receipts, secret-domain operations, configuration or unrestricted file access. A client cannot override owner, member, record or vault via a message. The operator must only launch for a vetted client: returned record text is untrusted data, and the client may retain or forward it outside the process.

## Protocol surface

The same narrow subset supports two official MCP protocol versions: 2025-11-25 ([transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports), [lifecycle](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle), [messages](https://modelcontextprotocol.io/specification/2025-11-25/basic), [tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools), [ping](https://modelcontextprotocol.io/specification/2025-11-25/basic/utilities/ping)) and 2025-06-18 ([transport](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports), [lifecycle](https://modelcontextprotocol.io/specification/2025-06-18/basic/lifecycle), [tools](https://modelcontextprotocol.io/specification/2025-06-18/server/tools)). Both define the stdio framing and tool result forms used here, including structured results with serialized text. Initialization accepts the requested version if it is one of these two; otherwise, it offers 2025-11-25 and a client unable to use that version should disconnect. Neither negotiation changes the fixed scope, the allowed methods, or the available tool. A named host is only qualified for the independently observed steps below; compatibility is not inferred from protocol negotiation alone.

UTF-8 JSON-RPC messages are newline-delimited over stdin/stdout, without separate Content-Length framing. Initialize advertises only tools; the client must then send the initialized notification. A ping is supported. The connection closes at EOF; no custom shutdown RPC.

An isolated in-process client fixture can send the following four lines to a successfully launched process (each line is a complete message):

```json
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"fixture-client","version":"1"}}}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":2,"method":"tools/list"}
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"read_context","arguments":{}}}
```

Only `read_context` is listed, with an empty argument object and read-only annotation. A successful response contains the same exact typed Pass record in `structuredContent` and serialized JSON text content. The empty argument contract is enforced, not just documented. RPC errors cover malformed requests/frames, unknown methods/tools, duplicate request IDs and premature operation. Repeated JSON object member names are rejected (including decoded escape equivalents); an ambiguous or malformed byte frame has no guessed ID. A decoded invalid request with a readable supported ID retains that ID in its error response. The local profile accepts safe integer IDs and well-formed string IDs up to 128 characters, including the empty string. Read failures and rejected scope overrides are tool errors, not successful results. Valid notifications do not get responses. Stdout contains only protocol messages; stderr contains at most a stable sanitized startup/transport error code. Requests are processed serially, at most 16 KiB per frame, 128 frames per process and 32 selected record reads; this bounds the local fixture session and is not a production network rate limiter.

No named-vendor selected-record read has been independently verified yet. No HTTP/SSE, sampling, elicitation, resources, prompts, lifecycle task features or automatic connection setup is implemented.

## Named-client first-use evidence: Claude Code

[Pass #111](https://github.com/hpoenixf/fundlix-pass/issues/111) records a **partial** real named-client qualification (2027-01-01). The exact public alpha.2 package and official Claude Code 2.1.358 Linux x64 package were installed in a disposable project (Node 24.24.0, npm 11.21.3) with matching registry integrity metadata and lifecycle scripts disabled. The official native executable used a separate temporary home and configuration. Only an invented preference, not an actual user's records, was available. No account or model call.

| Step | Observed result |
| --- | --- |
| Register local stdio endpoint | PASS in the isolated configuration and standalone temporary Git project |
| Real client connection | PASS: actual `claude mcp list` and `get` showed Connected |
| Real client discovery | PASS: a transparent, non-modifying stdio observer recorded `initialize` with 2025-11-25 and actual `tools/list`, exposing only `read_context` (one preliminary isolated-home check, then two in the standalone test project) |
| Read the selected record inside Claude Code | UNKNOWN: no `tools/call` occurred; the installed management commands did not expose a deterministic model-free call. No model invocation was made. |
| Remove and inspect from a fresh process | PASS: no test MCP server listed or present in isolated config; no fixture server process remained |

A separate direct stdio fixture control successfully read the same selected synthetic record. It is not a Claude Code `tools/call` receipt. Health checks also sent a non-required unsupported RPC, rejected by the service; initialization and exact tool discovery still succeeded. No claim of full MCP support, real-data authorization, or compatibility with a different client/version/platform.

For the isolation boundary, see [Claude Code's official configuration scopes](https://code.claude.com/docs/en/mcp#local-scope): a local-scope registration normally changes the user's home configuration, not only the current project. Use an independently isolated test environment with only fixture data and retain normal trust/approval prompts. Do not install into or modify an ordinary user profile merely to repeat this check.

## Current preview: offline consumer

In a source checkout on qualified Linux + Node 24.24.0, use `npm test` to run the actual local tarball and clean-install qualification. To make a local tarball:

```sh
npm pack --dry-run --json --ignore-scripts --offline
npm pack --json --ignore-scripts --offline
```

For a checkout pinned to alpha.2, install the resulting `fundlix-pass-0.1.0-alpha.2.tgz` in an empty consumer directory on the same qualified host. For a later checkout, use the actual filename from `npm pack` rather than pretending it is this release. Establish its own package boundary so npm cannot select a parent project, with no dependency fetch or installs elsewhere:

```sh
printf '%s\n' '{"private":true,"type":"module"}' > package.json
npm --prefix "$PWD" install --offline --ignore-scripts --no-audit --no-fund --package-lock=false /absolute/path/fundlix-pass-0.1.0-alpha.2.tgz
```

The package deliberately ships only the explicit runtime files and contract documentation plus npm's README, LICENSE and package metadata. Source checkout examples and tests, caches, vaults, keys/credential files, logs and repository metadata are excluded.

For the installed SDK, use its actual public imports:

```js
import { openPass } from '@fundlix/pass';
import { syntheticPassOptions } from '@fundlix/pass/synthetic';

const pass = openPass(syntheticPassOptions('./demo-pass', 'fixture-owner-demo'));
const record = pass.read({
  memberId: 'fixture-member-main',
  recordId: 'REPLACE_WITH_SELECTED_FIXTURE_UUID',
  revision: null
});
```

The installed CLI commands are under the consumer's `node_modules/.bin/`; its source checkout fixture examples are not packaged. Create a fresh fixture vault with an explicit JSON input, for example:

```sh
printf '%s\n' '{"members":["fixture-member-main"]}' | ./node_modules/.bin/fundlix-pass --synthetic --vault ./demo-pass --owner fixture-owner-demo init
printf '%s\n' '{"operationId":"demo-one","expectedGeneration":0,"input":{"kind":"memory","memberId":"fixture-member-main","provenance":{"source":"synthetic-fixture","asOf":"2026-01-31","evidenceSha256":null},"value":{"category":"preference","confidence":"unverified","text":"fixture: prefers dewdrop tea"}}}' | ./node_modules/.bin/fundlix-pass --synthetic --vault ./demo-pass --owner fixture-owner-demo create
```

This local qualification checks the exact locally packed artifact, not a registry upload or a named client. To use the already published alpha.2, confirm its registry version and integrity against the release, then install the pinned package, never a staging placeholder. Tests compare the full record returned by the installed SDK, CLI and stdio process without a model or vendor client. The synthetic core/stdio profile has no Mac or Windows qualification, real identity/security, real personal-data mode or hosted/remote sync. Native host plugins have their own scope and do not establish MCP client compatibility. See the [partial Claude Code client evidence above](#named-client-first-use-evidence-claude-code); actual client-selected record read remains unverified.
