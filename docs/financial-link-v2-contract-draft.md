# Confirmed original-to-record link: v2 candidate / 来源关联冷恢复契约

**Design for issue #54, not implemented or production-qualified.** Synthetic
fixtures only. Existing v1 contracts and published alpha remain unchanged.

## Evidence and the smallest compatible route

V1 originals have exactly one immutable generation (zero). An ordinary fact
and its receipt bind evidence and the reviewed request digest, not a reversible
raw locator or review packet. The existing link verifier authenticates both
stores only with the exact caller-retained packet; a lost packet is not
recoverable from a hash. The accompanying probe demonstrates these boundaries:

```sh
node --test test/financial-link-v2-contract-probe.mjs
```

Consider a **source-only, explicitly selected v2 archive adapter** using the
same archive directory and existing generation/CAS/encryption machinery:

- Preserve v1 generation zero byte-for-byte, including the original locator
  and raw SHA. No v1 migration, rewrite, heuristic discovery or permission
  expansion. A v1 reader refuses a directory containing a v2 generation.
- Admit one new bounded, versioned association state in generation one, linked
  to the exact predecessor file digest. It binds the original locator, exact
  reviewed packet/digest, original operation/receipt digest and record
  ID/member/revision/SHA. Use the existing full-snapshot representation
  (same authenticated raw bytes plus the association) for this small synthetic
  qualification only; logical original identity remains one, but encrypted
  storage bytes can be duplicated. A metadata-only delta with authenticated
  generation-zero retrieval would require separately reviewed storage semantics;
  do not treat this fixture layout as scalable PDF storage.
- Reuse the current link-validation predicates, not a caller-supplied
  assertion that an archive or receipt is authentic. A private, shared
  verifier may take a freshly checked archive receipt from the selected
  adapter; the existing v1 public verifier and ordinary record API remain
  unchanged. No new directory, catalog, index, service, or automatic reader.

## Explicit write and cold read

The trusted fixture host selects the exact existing locator and reviewed
packet. Verify the already durable ordinary create receipt, original archive,
and current fact revision before appending the association under the original
archive CAS and key continuity. No association writes while the ordinary
commit is unknown. Independently cold-read the exact published association
and reverify both stores before acknowledging success. Exact replay recovers
that result; a competing different association refuses. These are **two
transactions**: interruption can leave a committed fact with no proven link.

After restart the host explicitly chooses the locator, record ID, member and
expected current record SHA. V2 retrieves the protected packet, matches that
selection and independently verifies the real original metadata, original
op receipt and current record. Only selected link metadata is returned;
original-byte retrieval is a separate explicit selected operation. A renamed
or lost directory mapping is not discovered automatically; ordinary list,
search, export and startup briefing never invoke this adapter.

## Failure matrix / 验收边界

| Situation | Expected qualification |
| --- | --- |
| Valid v1 without association; wrong/missing key or archive | No confirmed-link result; never synthesize a packet or initialize a replacement |
| Invalid locator, scope, packet/hash, or receipt | Deny, no association write or inferred provenance |
| Known original receipt but amended/deleted fact | Refuse as current; no implicit link revision |
| Append interrupted before publish | Original remains; no new success claimed |
| Publish/readback uncertain; competing packet | Inspect exact selected durable association; no blind new write |
| Cold v2 with valid selected packet/current fact | Exact locator/record/receipt correspondence, no raw bytes or unrelated data returned |
| Old v1 reader, unselected record, ordinary export | Fail closed or preserve existing ordinary behavior, without private locator/raw disclosure |

Key loss, independent backup selection/retained receipts, retention/physical
erasure and real owner consent remain external qualification under #55.
This proves correspondence, not OCR correctness, issuer authenticity,
cross-store atomicity, global rollback prevention or production security.
