import { expect, test } from 'bun:test';
import { readModelRequestTexts } from './read-model-request-texts.ts';

test('it reads the text and tool result blocks of the last user message, in order', () => {
  const body = JSON.stringify({
    model: 'claude-haiku-5-5',
    messages: [
      { role: 'user', content: 'Plant the garlic.' },
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_1',
            content: [{ type: 'text', text: 'done' }],
          },
          { type: 'image', source: {} },
          { type: 'text', text: 'Water the beans.' },
        ],
      },
    ],
  });

  expect(readModelRequestTexts(body)).toStrictEqual(['done', 'Water the beans.']);
});

test('it reads a last message given as one string', () => {
  const body = JSON.stringify({ messages: [{ role: 'user', content: 'Sow the peas.' }] });

  expect(readModelRequestTexts(body)).toStrictEqual(['Sow the peas.']);
});

test('it reads a tool result given as one string', () => {
  const body = JSON.stringify({
    messages: [
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_2', content: 'held' }] },
    ],
  });

  expect(readModelRequestTexts(body)).toStrictEqual(['held']);
});

test('it reads no texts from a request with no messages', () => {
  expect(readModelRequestTexts(JSON.stringify({ messages: [] }))).toStrictEqual([]);
});

test('it skips a message after the last user message, such as the request settings', () => {
  const body = JSON.stringify({
    messages: [
      {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'toolu_3', content: 'written' }],
      },
      { role: 'system', content: [], output_config: { effort: 'medium' } },
    ],
  });

  expect(readModelRequestTexts(body)).toStrictEqual(['written']);
});
