# Publishing the Pass preview

Use **synthetic records only** for qualification, including the bundled host adapters. The protected publisher is restricted to canonical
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

## Separate DSH bundle releases / DSH 正式版

Only `@fundlix/dsh-pass` uses `publish-dsh.yml`. Its existing npm Trusted
Publisher is bound to `hpoenixf/fundlix-pass` and `npm-production`. Keep the
admin-only `dsh-v*` rule. Only the publish job can request OIDC. The core
preview, other products and the DSH `next` channel are independent.

1. 在 PR 中更新 `integrations/dsh/package.json` 的正式版本、用户文档和版本说明。
   选择大于当前 npm 所有正式版的 `MAJOR.MINOR.PATCH`，不使用前导零、预发布或构建后缀。
   运行 `node --test release.test.mjs`，等待 Verify 的两项检查通过后合并。
2. 确认 main 上的发布提交和版本。用该提交创建一次受保护的 `dsh-v<版本>` 标签。
   工作流比对标签、main 历史、包身份、文件清单和字节，核验 npm 版本索引和精确版本。
   已发布且内容相同的 latest 直接进入消费验收。版本倒退、同版不同包或索引矛盾时停止。
3. Linux 验收通过的 tarball 按 artifact ID 传给 publish。上传前再次比对清单、SHA-256 和
   npm 现状。只执行一次带 provenance 的 publish。若返回结果不明，先匿名轮询核对公开制品。
4. consumer 核对 npm 完整索引、安装索引、精确版本、公开包 SHA-256 和 SHA-512。
   另在空目录安装 `@latest`，核对锁文件、注册表签名和 SLSA 来源中的仓库、工作流、标签与提交。
   用临时 HOME、隔离内核密钥环和 Chrome 验收 DSH Web 空白会话与终端授权。检查摘要后，在原标签
   对应的 GitHub Release 写明版本、安装、升级、已知边界、SHA-256 和 Run。全程只用虚构记录。

### 恢复 / Recovery

- **consumer 失败**。先查看 `npm view @fundlix/dsh-pass dist-tags --registry=https://registry.npmjs.org/`
  和 `npm view @fundlix/dsh-pass@<版本> dist --registry=https://registry.npmjs.org/`。
  从独立空目录匿名下载并核对 qualify 给出的 SHA-256。完整索引、安装索引、版本接口和 CDN 可相差数分钟。
  即使 `npm view` 已更新，仍需在空目录运行 `npm pack @fundlix/dsh-pass@<版本> --ignore-scripts --prefer-online` 确认可用。
  公开内容正确后只执行 `gh run rerun <run-id> --job <consumer-job-id>`。该 job 没有发布权限。
- **publish 中断或结果不明**。先等 registry 同步，核对同一份制品和原 Run。
  如同版同包已是 latest，重跑失败的 publish 会再次查验后跳过上传并继续 consumer。
  只有确认该版本从未发出且故障已修复，才可重跑失败的发布 job。制品已过期时从原标签
  重新验收并核对历史摘要。内容冲突、已出现更高版本或状态持续矛盾时停止，调查后用新版本修正。
- **标签或候选包错误**。修复 PR 后递增版本，保留原有标签和已发布包。不要删除、移动标签，
  也不要用手工切换 dist-tag、写入 npm Token 或本机重发来恢复。
