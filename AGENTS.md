# Agent Guide: ai-anthropic

`ai-anthropic` is a **Providers** package of the IT Kamianets AI Framework (AI ITKP): Claude models
through the Anthropic API, built on the official `@anthropic-ai/sdk`.

- Framework docs: https://ai.itkamianets.com (architecture, security, all packages)
- Claude API docs: https://platform.claude.com/docs

Status: 0.1.2 (lists the key's models through `models()`, the Models API). Streaming chat with tool calls, thinking passthrough, prompt caching, refusal fallbacks
and error messages work, tested with the real SDK against `test/fake-anthropic.js`.

## Source map

| File | What it holds |
|---|---|
| `src/provider.ts` | `anthropic()`: the provider; `toAnthropicMessages`, `toAnthropicTools`, `DEFAULT_MODEL`. |
| `test/fake-anthropic.js` | A fake `/v1/messages` (SSE) and `/v1/models/{id}` for tests. |

## Stack and commands

- Node.js 24 LTS, TypeScript 7, ESM only. Runtime dependencies: `ai-core`, `@anthropic-ai/sdk`.
- `npm test` builds and runs `node --test` on `test/**/*.test.js`. CI runs it on every push to `master`.
- Published to npm as `@wawjs/ai-anthropic` only from pull requests (see "Pull requests and releases"). `ai-core` comes from npm at an exact version (`"@wawjs/ai-core": "0.4.2"`): exact versions only, never `^`, `~` or `||`, and `.npmrc` has `save-exact=true` (owner decision 2026-12-20).

## Rules for this package

- Use the official SDK only (no raw HTTP). Before changing request parameters, check them against the
  current Claude API docs: model IDs, thinking and effort rules, and beta names change.
- Default model `claude-opus-5-5` with `effort: 'high'` set explicitly (the model's own default is
  `medium`). Do not send `thinking` (always on for Opus 5.5) or sampling parameters (`temperature`,
  `top_p`, `top_k` are rejected by the current API version).
- Keep the server-side refusal fallback (`fallbacks: 'default'`, beta `server-side-fallback-2026-07-01`) on
  for models that support it.
- Send assistant turns of the current tool loop back unchanged (thinking blocks included); never edit or
  reorder earlier history.
- Never run tools from a turn that stopped at `max_tokens` or `refusal`.
- Tool names go to the API encoded (`encodeToolName`) and come back decoded.
- Credentials come from the SDK's own lookup or the `apiKey` option and never reach the model or apps.

## Pull requests and releases (agents open them)

Follow `CONTRIBUTING.md`. The owner reviews and merges; agents never merge a pull request, never merge the release
pull request and never tag, publish or create a GitHub release by hand.

1. `git switch master && git pull`, then `git switch -c <type>/<topic>` (`fix/`, `feat/`, `docs/`, `chore/`).
2. Make the change with its tests and docs; run `npm test`.
3. Write the changeset by hand as `.changeset/<topic>.md` (`'@wawjs/ai-anthropic': patch|minor` and one or two sentences for
   the developers who use the package). `src/`, `package.json`, `README.md`, `AI.md`, `BREAKING.md`, `LICENSE` ship; a change to them needs a changeset, or an
   empty one (`npx changeset --empty`) when it ships nothing for users. CI, tests and repository docs need none.
4. Commit in conventional style with a plain message, push the branch, and open the pull request with
   `gh pr create --base master` and a body that follows `.github/PULL_REQUEST_TEMPLATE.md`. Request the Copilot
   review.
5. Watch CI and fix failures on the branch. The Changeset job fails when shipped files changed without a
   changeset; the Preview job publishes a pkg.pr.new build (never commit its URL).
6. After the owner merges, the Release workflow opens or updates "chore(release): publish". Check its version bump
   and `CHANGELOG.md` entry and tell the owner; merging it releases.

How a release works: `.github/workflows/release.yml` runs `changesets/action` with `scripts/release.mjs` as the
publish script. It builds, publishes `./` when the version is not on npm yet with `npm publish --provenance`
(trusted publishing over OIDC, no npm token in the repository), creates the tag `@wawjs/ai-anthropic@<version>` and
writes it to `CHANGESETS_OUTPUT`; the action pushes the tag and creates the GitHub release from `CHANGELOG.md`.
`npm run release:dry-run` shows what would be published. The package's trusted publisher on npmjs.com is
`IT-Kamianets/ai-anthropic` with `release.yml`. `AI.md` and `BREAKING.md` ship with the package: keep `AI.md` in step with the
public API.

## Next steps

- Try against the real API with a key (`ANTHROPIC_API_KEY`) and check `usage.cache_read_input_tokens`.
- Keep thinking blocks across process restarts (they are kept in memory only today).
- Optional: `display: "updates"` progress notes between tool calls, shown as text in the terminal.

## Writing and commits

- Never use the em dash in any text: code, comments, docs or commit messages.
- Commit messages carry no Co-Authored-By or other AI attribution.
- When the API or status changes, update the site catalog (https://github.com/IT-Kamianets/ai.itkamianets.com)
  and the package docs in webart-work.
