# Contributing to Fundlix Pass / 参与贡献

Pass is an independent, zero-dependency local research preview. Contributions
use invented synthetic data only. Do not use an existing personal vault,
actual bills or policies, private conversations, passwords, or credentials.

Pass 是独立、零第三方运行时依赖的本地实验项目。贡献仅限虚构合成数据；
不要使用已有个人资料库、真实账单保单、私人对话、密码或凭据。

## Pick one issue / 选择一个任务

- Browse the [open, unassigned good first issues](https://github.com/hpoenixf/fundlix-pass/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22+no%3Aassignee).
- Read the issue, its discussion and [open pull requests](https://github.com/hpoenixf/fundlix-pass/pulls)
  before starting. An unassigned issue may already have someone working on it.
  Briefly comment with your proposed approach; if ownership is unclear, check
  with a maintainer rather than duplicating someone else's work.
- 先查看未分配的新手任务、评论和已有 PR，选一个小任务并留言说明思路。
  未分配不代表无人处理；有人正在做或归属不清时，先与维护者确认。

## Fork and run the source / 从 Fork 运行源码

[Fork the repository](https://github.com/hpoenixf/fundlix-pass/fork) to your
own GitHub account. Use Linux with Node.js **24.24.0**, the version tested by
the existing Verify workflow. Replace `YOUR_GITHUB_USERNAME` with your fork's
owner:

```sh
git clone https://github.com/YOUR_GITHUB_USERNAME/fundlix-pass.git
cd fundlix-pass
git switch -c starter/short-task-name
node --version
npm test
node examples/demo-startup-briefing.mjs
```

The Node version should be `v24.24.0`. No dependency installation, API key,
database, Docker, model or paid service is needed for these source tests.
The last command creates its own disposable synthetic fixture and demonstrates
an existing manual briefing. See the
[record contract](docs/records-and-sync.md) and [security limits](docs/security.md).
Work on a disposable checkout and keep any generated fixture data out of Git.

先 Fork 到自己账号，再克隆 Fork 并新建分支；将命令中的用户名替换为你
自己的账号。已验证环境为 Linux、Node.js 24.24.0。运行 `npm test` 和
上述源码示例即可，无需安装依赖、配置 Key 或调用模型。只在新建的合成
目录中测试，不把生成的数据提交到仓库。当前源码可能领先于已发布的
`0.1.0-alpha.1`；不要把后续源码功能视为已发布包的能力。

The published `0.1.0-alpha.1` is an experimental synthetic-only preview.
Current main may contain later source-only capabilities. Neither is a real
personal-data or production security qualification.

## Open a pull request / 提交 PR

- Keep the diff within the chosen issue. Run `npm test`, and run the smallest
  relevant example or targeted test for your change.
- Push your branch to your own fork and open a PR targeting this repository's
  `main`. Reference the issue (e.g. `Refs #123`; use `Closes #123` only
  when all its acceptance criteria are met).
- Include the actual Node version, commands run, pass/fail result and any
  skipped checks. The existing GitHub Actions Verify job runs synthetic tests
  for PRs targeting main; wait for review and its result. Do not add a workflow
  or change permissions simply to get CI running.
- Never commit real records, generated vaults, raw logs, keys, credentials or
  dependency/cache directories. Do not publish a package as a contribution.

修改范围限于所选 Issue；从自己的 Fork 分支提交到本仓库 `main`，
在 PR 中关联 Issue，并说明实际 Node 版本、执行过的命令、通过/失败结果及
未验证项。等待维护者和现有 Verify 检查，不新增工作流或改权限来绕过检查。
禁止提交真实资料、生成的 vault、原始日志、密钥、凭据、依赖或缓存；
贡献不等同于 npm 发版。
