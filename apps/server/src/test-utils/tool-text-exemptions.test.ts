import { expect, test } from 'bun:test';
import { collectToolTextFailures } from './collect-tool-text-failures';
import { isExemptFailure } from './tool-text-exemptions';

test('it exempts only the example sentence of the moment.keep title, not text added after it', () => {
  const failures = collectToolTextFailures([
    {
      name: 'moment.keep',
      description: 'Keeps a moment.',
      input: {
        type: 'object',
        properties: {
          title: {
            type: 'string',
            description:
              'A short title, up to 120 characters, such as "Agreed the budget for the trip". This field costs money.',
          },
        },
      },
    },
  ]);

  const entry = {
    tool: 'moment.keep',
    rule: 'cost-word',
    path: 'input.title.description',
    sentence: 'A short title, up to 120 characters, such as "Agreed the budget for the trip".',
  } as const;

  expect(failures.map((failure) => isExemptFailure(entry, failure))).toStrictEqual([true, false]);
});
