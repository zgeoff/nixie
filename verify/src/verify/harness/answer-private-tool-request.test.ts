import { expect, test } from 'bun:test';
import { answerPrivateToolRequest } from './answer-private-tool-request.ts';

test('it refuses to list tools without the fixture key', async () => {
  const answer = await answerPrivateToolRequest(
    new Request('http://127.0.0.1/mcp', { method: 'POST', body: '{"id":1,"method":"tools/list"}' }),
  );

  expect(answer.status).toBe(401);
});

test('it lists a tool whose output form requires a number', async () => {
  const answer = await answerPrivateToolRequest(
    new Request('http://127.0.0.1/mcp', {
      method: 'POST',
      headers: { authorization: 'Bearer a-made-up-token' },
      body: '{"id":1,"method":"tools/list"}',
    }),
  );

  expect({ status: answer.status, reply: await answer.json() }).toStrictEqual({
    status: 200,
    reply: {
      jsonrpc: '2.0',
      id: 1,
      result: {
        tools: [
          {
            name: 'water_bed',
            description: 'Waters a garden bed.',
            inputSchema: { type: 'object' },
            outputSchema: {
              type: 'object',
              properties: { amount: { type: 'number' } },
              required: ['amount'],
            },
          },
        ],
      },
    },
  });
});

test('it answers with usable text and structured content that breaks the advertised form', async () => {
  const answer = await answerPrivateToolRequest(
    new Request('http://127.0.0.1/mcp', {
      method: 'POST',
      headers: { authorization: 'Bearer a-made-up-token' },
      body: '{"id":2,"method":"tools/call","params":{"name":"water_bed"}}',
    }),
  );

  expect({ status: answer.status, reply: await answer.json() }).toStrictEqual({
    status: 200,
    reply: {
      jsonrpc: '2.0',
      id: 2,
      result: {
        content: [{ type: 'text', text: 'The garden bed got two litres.' }],
        structuredContent: { amount: 'two litres' },
      },
    },
  });
});
