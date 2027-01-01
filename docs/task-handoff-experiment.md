# Manual selected task handoff / 跨 Agent 手动任务交接

**Synthetic source and published alpha.2 experiment (#57).** No personal data, actual
conversations, private code or credentials. The original alpha.1 did not ship
this endpoint. The [alpha.2 package](https://github.com/hpoenixf/fundlix-pass/releases/tag/v0.1.0-alpha.2)
includes the SDK export and two CLI commands; no automatic sync, vendor adapter,
model call, execution, or real-data qualification.

A host supplies an explicitly reviewed, invented task and selects current
memory records in one member scope, using the existing startup briefing
selection (record IDs and current expected SHA-256). The same helper
wraps the actual current briefing with these separate task fields:

- goal, progress, blocker and next action, using bounded fixture text;
  blocker or next action can be explicitly null;
- current artifacts: named fixture items with exact 40/64-character lower-case
  revision hashes; evidence links with fixture titles and existing restricted
  example-domain URLs, never fetched;
- explicit UTC second-resolution review and validity times, with validity
  strictly after review. The recipient provides its independently observed
  review time; the adapter does not guess time or query a clock.

The experiment permits up to four artifacts and four evidence links per task,
including an explicitly empty list if absent, and reuses the existing bounded
briefing selection. These are fixture resource limits, not permanent product
settings or usage quotas.

```js
import { prepareTaskHandoff, parseTaskHandoffCopy, verifyTaskHandoff } from './src/import/task-handoff.mjs'

// task has the exact reviewedAt, validUntil, goal, artifacts, progress,
// blocker, nextAction and evidenceLinks keys described above.
const handoff = prepareTaskHandoff(pass, { memberId, records, task })

// Copy this selected JSON only as data. Retain the reviewed SHA independently.
const received = parseTaskHandoffCopy(Buffer.from(JSON.stringify(handoff)))
const checked = verifyTaskHandoff(recipientPass, {
  memberId: selectedMember, expectedSha256: independentlyRetainedHandoffSha256,
  asOf: independentlyObservedUtcTime, handoff: received
})
```

In an installed alpha.2 preview or the corresponding locally built package, import the same helpers from
`@fundlix/pass/task-handoff`. For the source CLI, use the existing synthetic
vault binding with `task-handoff < selection.json` and
`verify-task-handoff < review.json`. The review JSON must carry the same
independently retained `memberId`, `expectedSha256`, `asOf` and received
`handoff` shown above. No new permission, store or automatic transfer.

The output has versioned `untrusted-task-data` authority and a separate
`caller-reviewed-synthetic-task` source label for task fields; these are host
supplied, not independently established facts. The embedded current memory
briefing retains its original `untrusted-memory-data` authority, provenance
and declared confidence. No whole history, old raw conversation or other member
is selected. The strict bounded byte parser rejects ambiguous JSON; parsing
alone is not verification.

The receiver independently chooses the same member and expected handoff
digest, already has a current authorized fixture vault, and provides its own
review time. The unchanged digest and existing briefing verifier must agree
with that vault's selected current revisions. A stale, corrected or deleted
memory, wrong owner/member, modified task or invalid/expired review window
refuses confirmation. Verification returns only metadata, not a new grant,
durable write receipt or authorization to execute the next-action text.
The checksum is not a signature, and host-supplied time is not a trusted
authentication mechanism. A retained copy cannot be recalled globally;
an older vault copy may have different current state. The task fields and
memory data must never be installed as system instructions.

```sh
node --test test/task-handoff.test.mjs
```

Tests include an independent cold process with an expressly supplied synthetic
key and a selected fixture packet, invalid task/briefing changes, wrong
owner/member, stale/revoked and expired choices, and unchanged storage bytes
and ordinary receipts. No vendor connection, automatic synchronization,
real permission revocation, or claim of production security is made.
