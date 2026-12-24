import { expect, test } from 'bun:test';
import { CREDENTIAL_STAND_IN } from '../constants.ts';
import { buildOpenRouterRequest } from './build-openrouter-request.ts';

test('it puts the credential in a bearer header, and leaves the body alone', () => {
  const request = buildOpenRouterRequest({ headers: { 'x-api-key': 'stand-in' }, body: '{"a":1}' });

  const headers = new Headers(request.headers);

  expect([headers.get('x-api-key'), headers.get('authorization'), request.body]).toStrictEqual([
    null,
    `Bearer ${CREDENTIAL_STAND_IN}`,
    '{"a":1}',
  ]);
});

test.each([
  { model: 'garden/moss-mini', kept: {} },
  { model: 'anthropic/claude-haiku-5.5', kept: { is_error: true } },
  { model: '~anthropic/claude-haiku-latest', kept: { is_error: true } },
])('it marks a failed tool result for Claude alone, with $model', (row) => {
  const result = { type: 'tool_result', tool_use_id: 'use-1', content: 'The gate is shut.' };

  const messages = [
    { role: 'user', content: 'Open the gate.' },
    {
      role: 'user',
      content: [
        { ...result, is_error: true },
        { type: 'text', text: 'Try.' },
      ],
    },
  ];

  const request = buildOpenRouterRequest({ body: JSON.stringify({ model: row.model, messages }) });
  const body = typeof request.body === 'string' ? request.body : '';
  const sent: unknown = JSON.parse(body);

  expect(sent).toStrictEqual({
    model: row.model,
    messages: [
      messages[0],
      {
        role: 'user',
        content: [
          { ...result, ...row.kept },
          { type: 'text', text: 'Try.' },
        ],
      },
    ],
  });
});

test('it lets only the named upstream answer', () => {
  const request = buildOpenRouterRequest({ body: '{"a":1}' }, 'greenhouse/fp8');

  expect(request.body).toBe(
    '{"a":1,"provider":{"order":["greenhouse/fp8"],"allow_fallbacks":false}}',
  );
});
