import Anthropic from '@anthropic-ai/sdk';
import { decodeToolName, defineProvider, encodeToolName, type Message, type Provider, type SetupIO, type ToolSpec } from '@wawjs/ai-core';

type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;
type ContentBlockParam = Anthropic.Beta.Messages.BetaContentBlockParam;
type ToolParam = Anthropic.Beta.Messages.BetaTool;
type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/** The model agents use unless they pick another. */
export const DEFAULT_MODEL = 'claude-opus-5-5';

/** Models that accept the server-side refusal fallback (`fallbacks: "default"`). */
const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5']);
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

export interface AnthropicOptions {
	/** A Claude model ID. Default `claude-opus-5-5`. */
	model?: string;
	/** Default: the SDK's own lookup (ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, an `ant auth login` profile). */
	apiKey?: string;
	baseURL?: string;
	/** Output limit per model call. Default 64000 (the request is always streamed). */
	maxTokens?: number;
	/**
	 * How much effort the model puts in: `low` to `max`. Default `high`, a good level for agent work
	 * (Claude Opus 5.5 alone would default to `medium`).
	 */
	effort?: Effort;
	/**
	 * When the model declines a request for safety reasons, let the API retry it on a fallback model.
	 * Default `'default'` on models that support it; `false` turns it off.
	 */
	fallbacks?: 'default' | false | Array<{ model: string }>;
	/** An Anthropic client of your own (custom fetch, proxies, tests). */
	client?: Anthropic;
}

/**
 * Converts ai-api-schema messages to Anthropic messages. An assistant turn the provider produced in
 * this process is sent back exactly as the API returned it, thinking blocks included.
 */
export function toAnthropicMessages(messages: Message[], rawTurns: ReadonlyMap<string, ContentBlockParam[]> = new Map()): MessageParam[] {
	const out: MessageParam[] = [];
	for (const message of messages) {
		if (message.role === 'user') {
			const text = message.content.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n');
			if (text) out.push({ role: 'user', content: [{ type: 'text', text }] });
		} else if (message.role === 'assistant') {
			const calls = message.content.filter((p) => p.type === 'tool_call');
			const raw = calls.length ? rawTurns.get(calls[0].callId) : undefined;
			if (raw) {
				out.push({ role: 'assistant', content: raw });
				continue;
			}
			const content: ContentBlockParam[] = [];
			for (const part of message.content) {
				if (part.type === 'text' && part.text) content.push({ type: 'text', text: part.text });
				if (part.type === 'tool_call') content.push({ type: 'tool_use', id: part.callId, name: encodeToolName(part.tool), input: part.input });
			}
			if (content.length) out.push({ role: 'assistant', content });
		} else {
			const results: ContentBlockParam[] = message.content.flatMap((p) =>
				p.type === 'tool_result' ? [{ type: 'tool_result' as const, tool_use_id: p.callId, content: p.output, is_error: p.isError }] : [],
			);
			if (results.length) out.push({ role: 'user', content: results });
		}
	}
	return out;
}

/** Tool definitions with input streaming on and a cache breakpoint after the last one. */
export function toAnthropicTools(tools: ToolSpec[]): ToolParam[] {
	return tools.map((t, i) => ({
		name: encodeToolName(t.name),
		description: t.description,
		input_schema: t.input as ToolParam['input_schema'],
		eager_input_streaming: true,
		...(i === tools.length - 1 ? { cache_control: { type: 'ephemeral' as const } } : {}),
	}));
}

/** A readable error for the agent, from the SDK's typed errors. */
function explain(error: unknown): Error {
	if (error instanceof Anthropic.AuthenticationError) {
		return new Error('The Anthropic API refused the credentials. Set ANTHROPIC_API_KEY or run "ant auth login".');
	}
	if (error instanceof Anthropic.PermissionDeniedError) return new Error(`The Anthropic API denied access: ${error.message}`);
	if (error instanceof Anthropic.NotFoundError) return new Error(`Anthropic API: not found (is the model name right?): ${error.message}`);
	if (error instanceof Anthropic.RateLimitError) return new Error('The Anthropic API rate limit was reached; wait a moment and try again.');
	if (error instanceof Anthropic.APIError) return new Error(`Anthropic API error ${error.status ?? ''}: ${error.message}`.trim());
	return error instanceof Error ? error : new Error(String(error));
}

/** The provider to pass to createAgent: Claude models through the Anthropic API. */
export function anthropic(options: AnthropicOptions = {}): Provider {
	const model = options.model ?? DEFAULT_MODEL;
	const client = options.client ?? new Anthropic({ ...(options.apiKey ? { apiKey: options.apiKey } : {}), ...(options.baseURL ? { baseURL: options.baseURL } : {}) });
	/** Raw assistant content by tool call id, so the tool loop sends thinking blocks back unchanged. */
	const rawTurns = new Map<string, ContentBlockParam[]>();
	const remember = (ids: string[], content: ContentBlockParam[]) => {
		for (const id of ids) rawTurns.set(id, content);
		while (rawTurns.size > 1000) rawTurns.delete(rawTurns.keys().next().value!);
	};

	return defineProvider({
		name: 'anthropic',
		model,

		/** The Claude models this key may use, newest first (the Models API). */
		async models() {
			const list: Array<{ id: string; label?: string }> = [];
			for await (const info of client.models.list({ limit: 100 })) list.push({ id: info.id, ...(info.display_name ? { label: info.display_name } : {}) });
			return list;
		},

		async *chat({ system, messages, tools, model: sessionModel, signal }) {
			const useModel = sessionModel && sessionModel !== 'auto' ? sessionModel : model;
			const fallbacks = options.fallbacks ?? (FALLBACK_MODELS.has(useModel) ? 'default' : false);
			const params = {
				model: useModel,
				max_tokens: options.maxTokens ?? 64000,
				system: [{ type: 'text' as const, text: system, cache_control: { type: 'ephemeral' as const } }],
				messages: toAnthropicMessages(messages, rawTurns),
				...(tools.length ? { tools: toAnthropicTools(tools) } : {}),
				output_config: { effort: options.effort ?? 'high' },
				cache_control: { type: 'ephemeral' as const },
				...(fallbacks ? { betas: [FALLBACK_BETA], fallbacks } : {}),
			} as Anthropic.Beta.Messages.MessageCreateParamsStreaming;

			for (let attempt = 0; ; attempt++) {
				let streamedText = false;
				try {
					const stream = client.beta.messages.stream(params, { signal });
					for await (const event of stream) {
						if (event.type === 'content_block_delta' && event.delta.type === 'text_delta' && event.delta.text) {
							streamedText = true;
							yield { type: 'text', delta: event.delta.text };
						}
					}
					const message = await stream.finalMessage();
					const usage = message.usage;
					yield {
						type: 'usage',
						inputTokens: (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0),
						outputTokens: usage.output_tokens ?? 0,
					};

					if (message.stop_reason === 'refusal') {
						const details = (message as { stop_details?: { category?: string | null; explanation?: string | null } | null }).stop_details;
						throw new Error(`Claude declined this request${details?.category ? ` (${details.category})` : ''}${details?.explanation ? `: ${details.explanation}` : '.'}`);
					}
					const toolUses = message.content.filter((b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === 'tool_use');
					if (toolUses.length && message.stop_reason === 'max_tokens') {
						throw new Error('The answer was cut off at max_tokens while calling a tool, so the tool did not run. Raise maxTokens.');
					}
					if (toolUses.length) remember(toolUses.map((t) => t.id), message.content as unknown as ContentBlockParam[]);
					for (const use of toolUses) yield { type: 'tool_call', callId: use.id, tool: decodeToolName(use.name), input: use.input };
					return;
				} catch (error) {
					if (signal?.aborted) throw error;
					// A tool input the SDK could not parse, or a dropped connection: re-issue the turn,
					// but only before any text reached the user, and at most twice.
					const retryable = !(error instanceof Anthropic.APIError) && !(error instanceof Error && /^(Claude declined|The answer was cut off)/.test(error.message));
					if (retryable && !streamedText && attempt < 2) continue;
					throw explain(error);
				}
			}
		},

		/** Checks the credentials and the model with a free models lookup. */
		async setup(io: SetupIO) {
			try {
				await client.models.retrieve(model);
			} catch (error) {
				if (error instanceof Anthropic.AuthenticationError) {
					io.info('Claude needs credentials: set ANTHROPIC_API_KEY, or install the Anthropic CLI and run "ant auth login".');
				}
				throw explain(error);
			}
		},
	});
}
