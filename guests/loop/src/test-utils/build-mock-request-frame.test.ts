import { expect, test } from 'bun:test';
import { loopHostFrameSchema } from '@heynixie/wire/loop';
import { buildMockRequestFrame } from './build-mock-request-frame';

test('it builds a request frame that the host frame schema accepts', () => {
  const frame = buildMockRequestFrame();

  expect(loopHostFrameSchema.parse(frame)).toStrictEqual(frame);
});

test('it applies the request, the profile fields, the input fields and the output it is given', () => {
  const frame = buildMockRequestFrame({
    request: 12,
    profile: { api: 'openai-responses', model: 'gpt-test-1' },
    input: { system: 'You check the log.' },
    output: { type: 'object' },
  });

  expect(frame).toStrictEqual(
    expect.objectContaining({
      request: 12,
      profile: expect.objectContaining({ api: 'openai-responses', model: 'gpt-test-1' }),
      input: expect.objectContaining({ system: 'You check the log.' }),
      output: { type: 'object' },
    }),
  );
});
