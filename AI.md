# AI usage guide for @wawjs/ai-anthropic

Context for Codex, Claude Code, Cursor and other coding agents in a project that depends on
`@wawjs/ai-anthropic` (Node.js 24, ESM, TypeScript).

## What it is

A model provider for `@wawjs/ai-core` that talks to Claude through the Anthropic API with the official
`@anthropic-ai/sdk`: streaming chat with tool calls, prompt caching, refusal fallbacks and plain error messages.

## Agent instructions

Copy these notes into the project's `AGENTS.md` or `CLAUDE.md`:

```md
- Claude models come from `@wawjs/ai-anthropic`: `createAgent({ name, provider: anthropic() })`.
- Options of `anthropic({ ... })`: `model` (default `claude-opus-5-5`, or any Claude model ID), `effort`
  (`low`, `medium`, `high` (default), `xhigh`, `max`), `maxTokens` (64000), `fallbacks` (`'default'`, `false` or a list),
  `apiKey`, `baseURL`, `client`.
- Do not pass `thinking`, `temperature`, `top_p` or `top_k`: the current API rejects the sampling parameters and
  Claude Opus 5.5 always thinks. Do not call the Anthropic API with raw HTTP; use the SDK through this provider.
- Credentials stay on the agent host: `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, or an `ant auth login` profile,
  or the `apiKey` option. Never send a key to the model or to an app.
- Before changing request parameters, check them against the current Claude API docs (model IDs, effort and beta
  names change).
- Test with the real SDK against a fake endpoint: pass `baseURL` (or `client`) pointing at a local server.
```

## Public API

| API | Use |
|---|---|
| `anthropic(options?)` | The `Provider` for `createAgent`. It also has `setup(io)` (checks credentials and the model with a free lookup) and `models()` (the key's models, from the Models API). |
| `AnthropicOptions` | The option type above. |
| `toAnthropicMessages(messages, rawTurns?)` | `ai-api-schema` messages to Anthropic messages. A turn produced in this process is sent back exactly as the API returned it. |
| `toAnthropicTools(tools)` | Tool specs to Anthropic tools, with input streaming and a cache breakpoint. |
| `DEFAULT_MODEL` | `claude-opus-5-5`. |

## What it does

- Streams text and tool inputs; `ai-core` validates every input against the tool's schema before it runs.
- Sets `effort: 'high'` explicitly (the model's own default is `medium`).
- Caches the tools, the system prompt and the conversation, so long sessions cost less; usage counts cached tokens
  as input.
- Keeps the server-side refusal fallback on (`fallbacks: 'default'`, beta `server-side-fallback-2026-07-01`) for
  the models that support it.
- Sends the assistant turns of the current tool loop back unchanged, thinking blocks included, and never edits
  earlier history. The raw turns live in memory only, so after a process restart a turn is rebuilt from text and tool
  calls.
- Encodes tool names for the API (`encodeToolName`) and decodes them in answers.

## Traps

- A refusal (`stop_reason: refusal`) ends the turn with its category. A tool call cut off at `max_tokens` never runs.
- The SDK retries 429 and 5xx twice by itself; other errors come back as plain messages.
- A turn that must keep thinking blocks across restarts is not supported yet.
- The package is `0.x`: a minor release may break (see `BREAKING.md`).

## Boundaries

- The agent engine, tools and permissions: `@wawjs/ai-core` (a dependency).
- A local model that works offline: `@wawjs/ai-ollama`.
