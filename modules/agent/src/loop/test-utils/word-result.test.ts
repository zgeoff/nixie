import { expect, test } from 'bun:test';
import type { ActionID } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { toTagged } from '@zgeoff/std';
import { createSurfaceHost } from './create-surface-host.ts';
import { wordResult } from './word-result.ts';

test('it words a result with no tool use', async () => {
  const testHost = await startTestHost({ features: [] });

  const outcome = await wordResult(
    createSurfaceHost({ host: testHost.host }),
    { ownerName: 'Robin' },
    {
      listing: {
        operation: 'garden.look',
        group: { name: 'garden', about: null },
        toolName: 'garden_look',
        description: 'Says what grows.',
        isFromOutside: false,
        input: {},
        output: { type: 'string' },
        refusal: null,
        effects: [],
        content: null,
        pins: {},
        keepsResult: true,
      },
      result: { kind: 'done', actionID: toTagged<ActionID>('a-1'), value: 'beans' },
      threadID: 'bed',
      zone: 'UTC',
    },
  );

  expect([outcome.kind, outcome.text]).toStrictEqual(['done', '"beans"']);
});
