import { expect, test } from 'bun:test';
import { openTestProcess } from './open-test-process.ts';

test('it reads the functions of a script, and replays it', async () => {
  const process = await openTestProcess();

  const code = 'return nixie.garden.water({});';

  const used = await process.readFunctions(code);

  const next = await process.replay(
    {
      code,
      functions: [{ operation: 'garden.water', area: 'garden', name: 'water' }],
      startedAtMs: 0,
      zone: 'UTC',
      seed: 'peas',
    },
    [],
    new AbortController().signal,
  );

  expect({ used, next }).toStrictEqual({
    used: { kind: 'found', functions: [{ area: 'garden', name: 'water', line: 1 }] },
    next: {
      kind: 'wants',
      calls: [{ operation: 'garden.water', count: 1, input: {} }],
      end: null,
    },
  });
});
