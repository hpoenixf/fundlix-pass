# Publishing the Pass synthetic preview

Pass is **synthetic-only**. The protected publisher is restricted to canonical
alpha versions and the npm `next` tag. It does not qualify any real passwords,
credentials, personal records, bills or policies for storage. Public publication
is established only by registry version/tag/digest readback and the installed
consumer, not by a successful Git commit.

## Bootstrap once, explicitly

This workflow follows the existing Data/Eval protected npm release pattern, with
Suite's artifact-ID handoff. It does **not** inherit their npm identity or token
scope. On a new package, or a package that has only the `0.0.0-stage` placeholder
or lacks an approved `next` alpha, the workflow stops with
`BOOTSTRAP_REQUIRED`. Do not run a tag repeatedly to bootstrap publication.

1. Qualify the exact first preview tarball from the reviewed main commit. The
   offline test can retain the **actual tested** archive and receipt using
   `GITHUB_SHA` (the exact reviewed commit) and `FUNDLIX_VERIFIED_DIR` (a new
   empty directory). Confirm package name, alpha version, public/next, exact file
   allowlist, SHA-256 and SHA-512 integrity.
2. Only an already authorized, scoped release process with permission for
   `@fundlix/pass` may submit that exact archive. The recommended first-package
   process is `npm stage publish <verified-package.tgz> --access public --tag next
   --registry=https://registry.npmjs.org/ --ignore-scripts`. A maintainer
   reviews the returned stage ID and exact content, then personally approves
   using npm's required 2FA. A visible staging placeholder or stage ID is
   **not** the approved alpha. Do not source, copy or create credentials as a
   fallback. If the authorized staging identity or approval is unavailable,
   stop and keep the verified archive.
3. Independently read the actual approved version, `next` tag, integrity and
   public package in an empty consumer. Never explicitly move an alpha to
   `latest`. npm assigned both `next` and `latest` on the first published
   `0.1.0-alpha.1` despite its explicit `next` publication. This historical
   preview is **not stable**. The guard allows only this exact historical
   `latest` alpha, bound to the published SHA-512 integrity and canonical
   tarball URL in both package and exact-version metadata. Subsequent previews
   advance only `next`; any different prerelease or unknown `latest` is
   refused. Do not move or remove the historical tag as part of this flow.

See [npm staged publishing](https://docs.npmjs.com/staged-publishing/) and
[npm trusted publishing](https://docs.npmjs.com/trusted-publishers/).

## Package-specific trusted publishing, after bootstrap

The account owner must separately authorize the exact npm package
`@fundlix/pass` → GitHub owner `hpoenixf`, repository `fundlix-pass`, workflow
`publish.yml`, environment `npm-production`, with permission for `npm publish`.
The Data, Eval and Suite trusted publishers do not authorize Pass. Do not
configure tokens, other repository trusts or dist-tag mutation as substitutes.
Keep npm provenance and the protected environment. Restrict creation of
`vMAJOR.MINOR.PATCH-alpha.N` tags to the authorized release identity and prevent
updates/deletions; restrict the environment to that tag pattern. Configuration
must be independently verified; this repository file does not grant or assert
npm permissions.

For subsequent releases, merge the reviewed version and tests to main, then
the authorized process creates the new protected preview tag. Ordinary commits
and PRs never publish. The unprivileged verify job checks exact tag, main
ancestry, manifest and registry. It tests and cold-installs the candidate and
retains the exact archive and receipt. A new alpha must strictly exceed the
approved `next` alpha. An existing exact current version skips publishing;
an inconsistent registry response or an older version stops. Only the separate
publish job has OIDC permission, rechecks the exact artifact ID, version,
SHA-256/SRI and eligibility, and publishes explicitly to `next`. Never move a
tag or re-run an uncertain upload without checking actual npm state.

The independent consumer downloads only the canonical public tarball, verifies
version, `next`, SHA-256, SHA-512 integrity and bytes, then installs the exact
downloaded archive offline into an anonymous empty consumer and exercises SDK,
CLI and selected stdio. A failed consumer may be retried; its job has no upload
permission. No stable or real-data release is authorized by this workflow.

## Separate DSH bundle releases

The protected tag `dsh-v1.0.0` triggers `publish-dsh.yml` on the reviewed main
commit. This release promotes only `@fundlix/dsh-pass` to latest. Its previous
latest must be the staging placeholder or the same verified version. The
alpha.6 package remains on next as the upgrade baseline. Core tags are separate.

Keep the dsh-v* admin-only tag rule, the npm-production tag allowlist and
the npm trusted publisher for hpoenixf/fundlix-pass, publish-dsh.yml,
npm-production. Only the publish job has OIDC write permission. No registry
credentials are needed for the isolated Linux tests or anonymous readback.

Check the archive allowlist and checksum, legacy upgrade and recovery,
TTY prompts, kernel session, DSH Web and uninstall before publication.
If only readback fails, verify the registry and retry the consumer job alone.
Never move an existing tag. For future versions review the explicit version
and predecessor checks in the workflow and check-archive.mjs in the release PR.
