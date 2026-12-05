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
- Published to npm as `@wawjs/ai-anthropic` when the owner asks for a release; no tags or GitHub releases. `ai-core` comes from npm (`^0.3.0 || ^0.4.0`).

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

## Next steps

- Try against the real API with a key (`ANTHROPIC_API_KEY`) and check `usage.cache_read_input_tokens`.
- Keep thinking blocks across process restarts (they are kept in memory only today).
- Optional: `display: "updates"` progress notes between tool calls, shown as text in the terminal.

## Writing and commits

- Never use the em dash in any text: code, comments, docs or commit messages.
- Commit messages carry no Co-Authored-By or other AI attribution.
- When the API or status changes, update the site catalog (https://github.com/IT-Kamianets/ai.itkamianets.com)
  and the package docs in webart-work.
