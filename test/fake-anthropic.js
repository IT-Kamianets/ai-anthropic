import { createServer } from 'node:http';

/**
 * A fake Anthropic API: POST /v1/messages answers with scripted streams (SSE), GET /v1/models/{id}
 * answers for known models. Each answer is { blocks, stopReason, usage, stopDetails } or { status, error }.
 * Blocks: { type: 'text', text } | { type: 'thinking', signature } | { type: 'tool_use', id, name, input }.
 */
export async function fakeAnthropic({ answers = [], models = ['claude-opus-5-5'], apiKey = 'test-key' } = {}) {
	const requests = [];
	const server = createServer(async (req, res) => {
		let body = '';
		for await (const chunk of req) body += chunk;
		requests.push({ method: req.method, url: req.url, headers: req.headers, body: body ? JSON.parse(body) : undefined });
		const json = (status, value) => {
			res.writeHead(status, { 'content-type': 'application/json' });
			res.end(JSON.stringify(value));
		};
		const sentKey = req.headers['x-api-key'] ?? req.headers.authorization?.replace(/^Bearer /, '');
		if (sentKey !== apiKey) return json(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
		if (req.method === 'GET' && req.url.startsWith('/v1/models/')) {
			const id = decodeURIComponent(req.url.slice('/v1/models/'.length));
			if (!models.includes(id)) return json(404, { type: 'error', error: { type: 'not_found_error', message: `model: ${id}` } });
			return json(200, { type: 'model', id, display_name: id, created_at: '2026-01-01T00:00:00Z' });
		}
		if (req.method !== 'POST' || !req.url.startsWith('/v1/messages')) return json(404, { type: 'error', error: { type: 'not_found_error', message: 'no route' } });

		const answer = answers.shift() ?? { blocks: [{ type: 'text', text: '(no more answers)' }] };
		if (answer.status) return json(answer.status, { type: 'error', error: answer.error });

		res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
		const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
		const usage = { input_tokens: 10, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, ...answer.usage };
		send('message_start', {
			message: { id: 'msg_1', type: 'message', role: 'assistant', model: requests.at(-1).body.model, content: [], stop_reason: null, stop_sequence: null, usage },
		});
		answer.blocks.forEach((block, index) => {
			if (block.type === 'text') {
				send('content_block_start', { index, content_block: { type: 'text', text: '' } });
				for (const piece of block.text.match(/.{1,6}/gs) ?? []) send('content_block_delta', { index, delta: { type: 'text_delta', text: piece } });
			} else if (block.type === 'thinking') {
				send('content_block_start', { index, content_block: { type: 'thinking', thinking: '', signature: '' } });
				send('content_block_delta', { index, delta: { type: 'signature_delta', signature: block.signature } });
			} else if (block.type === 'tool_use') {
				send('content_block_start', { index, content_block: { type: 'tool_use', id: block.id, name: block.name, input: {} } });
				const text = block.rawInput ?? JSON.stringify(block.input);
				for (const piece of text.match(/.{1,8}/gs) ?? []) send('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: piece } });
			}
			send('content_block_stop', { index });
		});
		const stopReason = answer.stopReason ?? (answer.blocks.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn');
		send('message_delta', {
			delta: { stop_reason: stopReason, stop_sequence: null, ...(answer.stopDetails ? { stop_details: answer.stopDetails } : {}) },
			usage: { output_tokens: answer.outputTokens ?? 20 },
		});
		send('message_stop', {});
		res.end();
	});
	await new Promise((r) => server.listen(0, '127.0.0.1', r));
	const baseURL = `http://127.0.0.1:${server.address().port}`;
	return { baseURL, apiKey, requests, close: () => new Promise((r) => server.close(r)) };
}
