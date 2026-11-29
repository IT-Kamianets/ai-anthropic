# ai-anthropic

Claude models through the [Anthropic API](https://platform.claude.com) for the
[IT Kamianets AI Framework](https://ai.itkamianets.com) (AI ITKP): streaming chat with tool calls,
prompt caching and refusal fallbacks. Layer **Providers**.

> Status: **0.1.0**. Tested with the official SDK against a fake Anthropic API. Not published to npm.

Use it when an agent needs a strong hosted model, for example a coding agent such as wawCode. For agents
that must stay offline, use [`ai-ollama`](https://github.com/IT-Kamianets/ai-ollama); switching is one
line.

## Install

```bash
npm install @wawjs/ai-anthropic
```

Node.js 24, [`@wawjs/ai-core`](https://github.com/IT-Kamianets/ai-core) and the official
[`@anthropic-ai/sdk`](https://www.npmjs.com/package/@anthropic-ai/sdk).

## Credentials

The SDK finds them by itself, in this order: `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, a profile from
`ant auth login` (the Anthropic CLI). Credentials stay on the agent host; the agent never sees them.
`provider.setup()` checks them with a free model lookup.

## Use it

```ts
import { createAgent } from '@wawjs/ai-core';
import { anthropic } from '@wawjs/ai-anthropic';

const agent = createAgent({ name: 'my-agent', provider: anthropic() });
await agent.chat();
```

| Option | Default | What it does |
|---|---|---|
| `model` | `claude-opus-5-5` | Any Claude model ID, such as `claude-sonnet-5-5` or `claude-haiku-5-5`. |
| `effort` | `high` | `low`, `medium`, `high`, `xhigh` or `max`: how much the model thinks and how thorough it is. |
| `maxTokens` | `64000` | Output limit per model call. Requests are always streamed. |
| `fallbacks` | `'default'` where supported | When the model declines for safety reasons, the API retries on a fallback model in the same call (`server-side-fallback-2026-07-01`). `false` turns it off. |
| `apiKey`, `baseURL`, `client` | the SDK's lookup | Your own credentials, endpoint, or a configured `Anthropic` client. |

## What it does for you

- **Streaming**: text arrives as it is written; tool inputs stream too (`eager_input_streaming`), and
  `ai-core` validates every input against the tool's schema before it runs.
- **Thinking**: Claude Opus 5.5 always thinks. Within a turn's tool loop, the provider sends each
  assistant turn back exactly as the API returned it, thinking blocks included.
- **Prompt caching**: breakpoints after the tools and the system prompt, and automatic caching of the
  conversation, so long sessions cost far less. Usage reports cached tokens as input.
- **Safety stops**: a refusal (`stop_reason: refusal`) ends the turn with its category; a tool call cut off
  at `max_tokens` never runs.
- **Errors**: bad credentials, rate limits and unknown models come back as plain messages. The SDK retries
  429 and 5xx twice by itself.

## API

| API | What it does |
|---|---|
| `anthropic(options)` | The provider for `createAgent`. |
| `provider.setup(io)` | Checks the credentials and the model. |
| `toAnthropicMessages(messages, rawTurns?)` | ai-api-schema messages to Anthropic messages. |
| `toAnthropicTools(tools)` | Tool specs to Anthropic tools, with input streaming and a cache breakpoint. |
| `DEFAULT_MODEL` | `claude-opus-5-5`. |

## Development

```bash
npm install
npm test   # the real SDK against a fake Anthropic API with SSE streams (test/fake-anthropic.js)
```

## License

MIT
