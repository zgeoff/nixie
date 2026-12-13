import { expect, test } from 'bun:test';
import { z } from 'zod';
import { collectBodyMatches } from './collect-body-matches';

test('it collects each value the schema accepts from tool result blocks, in message order', () => {
  const body = {
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_01',
            content: [
              { type: 'text', text: JSON.stringify({ skill: 'tide-tables', text: '# Tides' }) },
            ],
          },
        ],
      },
      { role: 'assistant', content: [{ type: 'text', text: 'Reading the next one.' }] },
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_02',
            content: JSON.stringify({ skill: 'bird-log', text: '# Birds' }),
          },
        ],
      },
    ],
  };

  const schema = z.looseObject({ skill: z.string(), text: z.string() });

  expect(collectBodyMatches(body, schema)).toStrictEqual([
    { skill: 'tide-tables', text: '# Tides' },
    { skill: 'bird-log', text: '# Birds' },
  ]);
});

test('it collects nothing from text that is not JSON', () => {
  const body = { messages: [{ role: 'user', content: 'read the {tide} table' }] };
  const schema = z.looseObject({ skill: z.string() });

  expect(collectBodyMatches(body, schema)).toStrictEqual([]);
});

test('it reads the skill JSON in a fenced tool result', () => {
  const body = {
    messages: [
      {
        role: 'user',
        content:
          '<tool-result source="untrusted" fence="ab">\n{"skill":"tide-tables"}\n</tool-result fence="ab">',
      },
    ],
  };

  const schema = z.object({ skill: z.string() });

  expect(collectBodyMatches(body, schema)).toStrictEqual([{ skill: 'tide-tables' }]);
});
