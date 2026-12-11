import { expect, test } from 'bun:test';
import { addOutputFormat } from './add-output-format';

test('it adds the format to the output config of a Messages body and keeps its effort', () => {
  const body = addOutputFormat(
    'anthropic-messages',
    { model: 'claude-sonnet-4-5', output_config: { effort: 'high' } },
    { type: 'object' },
  );

  expect(body).toStrictEqual({
    model: 'claude-sonnet-4-5',
    output_config: { effort: 'high', format: { type: 'json_schema', schema: { type: 'object' } } },
  });
});

test('it adds a strict format to the text of a Responses body and keeps its verbosity', () => {
  const body = addOutputFormat(
    'openai-responses',
    { model: 'gpt-test-1', text: { verbosity: 'low' } },
    { type: 'object', properties: {}, additionalProperties: false },
  );

  expect(body).toStrictEqual({
    model: 'gpt-test-1',
    text: {
      verbosity: 'low',
      format: {
        type: 'json_schema',
        name: 'output',
        schema: { type: 'object', properties: {}, additionalProperties: false },
        strict: true,
      },
    },
  });
});

test('it refuses a body that is not an object', () => {
  expect(() => addOutputFormat('openai-responses', 'body', { type: 'object' })).toThrowWithMessage(
    TypeError,
    /not an object/u,
  );
});
