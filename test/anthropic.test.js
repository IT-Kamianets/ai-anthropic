import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAgent, defineTool } from '@wawjs/ai-core';
import { anthropic, toAnthropicMessages, toAnthropicTools, DEFAULT_MODEL, packageName } from '../dist/index.js';
import { fakeAnthropic } from './fake-anthropic.js';

const readNote = defineTool({
	name: 'notes.read',
	description: 'Reads a note.',
	input: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
	access: ['read'],
	run: ({ id }) => `note ${id}: buy milk`,
});

const providerFor = (server, extra = {}) => anthropic({ apiKey: server.apiKey, baseURL: server.baseURL, ...extra });
const messageRequests = (server) => server.requests.filter((r) => r.url.startsWith('/v1/messages')).map((r) => r.body);

test('the entry point exports the package name and the default model', () => {
	assert.equal(packageName, '@wawjs/ai-anthropic');
	assert.equal(DEFAULT_MODEL, 'claude-opus-5-5');
});

test('an agent chats and calls tools; thinking blocks go back unchanged in the tool loop', async () => {
	const server = await fakeAnthropic({
		answers: [
			{ blocks: [{ type: 'thinking', signature: 'sig-1' }, { type: 'text', text: 'Let me read it.' }, { type: 'tool_use', id: 'toolu_01', name: 'notes__read', input: { id: '7' } }], usage: { input_tokens: 100, cache_read_input_tokens: 50 } },
			{ blocks: [{ type: 'text', text: 'It says buy milk.' }], usage: { input_tokens: 30, cache_read_input_tokens: 150 } },
		],
	});
	try {
		const agent = createAgent({ name: 'notes', provider: providerFor(server), tools: [readNote] });
		const result = await agent.run('What is in note 7?');
		assert.equal(result.text, 'It says buy milk.');
		assert.equal(result.stopReason, 'end');
		assert.deepEqual(result.events.at(-1).usage, { inputTokens: 330, outputTokens: 40 });
		assert.equal(result.events.find((e) => e.type === 'tool_call').callId, 'toolu_01');

		const [first, second] = messageRequests(server);
		assert.equal(first.model, 'claude-opus-5-5');
		assert.equal(first.max_tokens, 64000);
		assert.equal(first.stream, true);
		assert.deepEqual(first.output_config, { effort: 'high' });
		assert.deepEqual(first.cache_control, { type: 'ephemeral' });
		assert.deepEqual(first.system[0].cache_control, { type: 'ephemeral' });
		assert.match(first.system[0].text, /You are notes/);
		assert.equal(first.tools[0].name, 'notes__read');
		assert.equal(first.tools[0].eager_input_streaming, true);
		assert.deepEqual(first.tools.at(-1).cache_control, { type: 'ephemeral' });
		assert.equal(first.fallbacks, 'default', 'refusal fallback is on for claude-opus-5-5');
		assert.equal(first.thinking, undefined, 'thinking is left to the model default');

		const assistant = second.messages[1];
		assert.equal(assistant.role, 'assistant');
		assert.deepEqual(assistant.content.map((b) => b.type), ['thinking', 'text', 'tool_use']);
		assert.equal(assistant.content[0].signature, 'sig-1');
		assert.deepEqual(second.messages[2], { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_01', content: 'note 7: buy milk', is_error: false }] });

		const beta = server.requests.find((r) => r.url.startsWith('/v1/messages')).headers['anthropic-beta'];
		assert.match(beta, /server-side-fallback-2026-07-01/);
	} finally {
		await server.close();
	}
});

test('options: model, effort, maxTokens, fallbacks off', async () => {
	const server = await fakeAnthropic({ answers: [{ blocks: [{ type: 'text', text: 'ok' }] }] });
	try {
		const provider = providerFor(server, { model: 'claude-haiku-5-5', effort: 'low', maxTokens: 2000 });
		await createAgent({ name: 'a', provider }).run('hi');
		const [request] = messageRequests(server);
		assert.deepEqual([request.model, request.output_config.effort, request.max_tokens], ['claude-haiku-5-5', 'low', 2000]);
		assert.equal(request.fallbacks, undefined, 'no fallback for models without it');
		assert.equal(request.tools, undefined, 'no tools, no tools field');
	} finally {
		await server.close();
	}
});

test('a refusal ends the turn with an explained error', async () => {
	const server = await fakeAnthropic({ answers: [{ blocks: [{ type: 'text', text: 'I can' }], stopReason: 'refusal', stopDetails: { type: 'refusal', category: 'cyber', explanation: 'not allowed' } }] });
	try {
		const result = await createAgent({ name: 'a', provider: providerFor(server) }).run('x');
		assert.equal(result.stopReason, 'error');
		assert.match(result.events.find((e) => e.type === 'error').message, /Claude declined this request \(cyber\): not allowed/);
	} finally {
		await server.close();
	}
});

test('a tool call cut off at max_tokens does not run', async () => {
	let ran = 0;
	const tool = defineTool({ name: 'notes.read', description: 'r', input: { type: 'object' }, access: ['read'], run: () => (ran++, 'x') });
	const server = await fakeAnthropic({ answers: [{ blocks: [{ type: 'tool_use', id: 'toolu_9', name: 'notes__read', input: { id: '1' } }], stopReason: 'max_tokens' }] });
	try {
		const result = await createAgent({ name: 'a', provider: providerFor(server), tools: [tool] }).run('x');
		assert.equal(ran, 0);
		assert.match(result.events.find((e) => e.type === 'error').message, /cut off at max_tokens/);
	} finally {
		await server.close();
	}
});

test('API errors are explained: bad credentials, rate limit, missing model', async () => {
	const limit = { status: 429, error: { type: 'rate_limit_error', message: 'slow down' } };
	const server = await fakeAnthropic({ answers: [limit, limit, limit] }); // the SDK retries twice
	try {
		const wrongKey = anthropic({ apiKey: 'wrong', baseURL: server.baseURL });
		let result = await createAgent({ name: 'a', provider: wrongKey }).run('x');
		assert.match(result.events.find((e) => e.type === 'error').message, /refused the credentials/);

		const limited = providerFor(server);
		result = await createAgent({ name: 'a', provider: limited }).run('x');
		assert.match(result.events.find((e) => e.type === 'error').message, /rate limit/);

		await assert.rejects(providerFor(server, { model: 'claude-nope' }).setup({ confirm: async () => true, info() {} }), /not found/);
		const infos = [];
		await assert.rejects(wrongKey.setup({ confirm: async () => true, info: (m) => infos.push(m) }), /credentials/);
		assert.match(infos[0], /ANTHROPIC_API_KEY/);
		await providerFor(server).setup({ confirm: async () => true, info() {} });
	} finally {
		await server.close();
	}
});

test('toAnthropicMessages and toAnthropicTools', () => {
	const t = '2026-11-29T00:00:00.000Z';
	const messages = [
		{ id: 'm1', role: 'user', content: [{ type: 'text', text: 'hi' }], createdAt: t },
		{ id: 'm2', role: 'assistant', content: [{ type: 'text', text: 'reading' }, { type: 'tool_call', callId: 'c_1', tool: 'files.read', input: { path: 'a' } }], createdAt: t },
		{ id: 'm3', role: 'tool', content: [{ type: 'tool_result', callId: 'c_1', tool: 'files.read', output: 'missing', isError: true }], createdAt: t },
		{ id: 'm4', role: 'assistant', content: [], createdAt: t },
	];
	assert.deepEqual(toAnthropicMessages(messages), [
		{ role: 'user', content: [{ type: 'text', text: 'hi' }] },
		{ role: 'assistant', content: [{ type: 'text', text: 'reading' }, { type: 'tool_use', id: 'c_1', name: 'files__read', input: { path: 'a' } }] },
		{ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'c_1', content: 'missing', is_error: true }] },
	]);
	const raw = new Map([['c_1', [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'tool_use', id: 'c_1', name: 'files__read', input: { path: 'a' } }]]]);
	assert.equal(toAnthropicMessages(messages, raw)[1].content[0].type, 'thinking');

	const tools = toAnthropicTools([
		{ name: 'a.b', description: 'd', input: { type: 'object' } },
		{ name: 'c', description: 'd', input: { type: 'object' } },
	]);
	assert.equal(tools[0].cache_control, undefined);
	assert.deepEqual(tools[1].cache_control, { type: 'ephemeral' });
	assert.equal(tools[0].name, 'a__b');
});
