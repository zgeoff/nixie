import { expect, test } from 'bun:test';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { buildInputDigest } from './build-input-digest.ts';

function setupTest() {
  const fingerprints: { purpose: string; text: string }[] = [];

  const relock = {
    name: 'garden.relock',
    operation: {
      description: 'Changes the code of a gate.',
      input: z.object({ gate: z.string(), code: z.string() }),
      output: z.null(),
      secret: { input: ['code'] },
      impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
      describe: () => ({ sentence: 'Change the code of a gate.', fields: [] }),
      apply: () => done(null),
    },
  };

  return {
    fingerprints,
    digest: (gate: string, code: string) =>
      buildInputDigest(relock, { gate, code }, (purpose, value) => {
        fingerprints.push({ purpose, text: new TextDecoder().decode(value) });

        return new Uint8Array([0, 15, 255]);
      }),
  };
}

test('it digests the name and the open fields, and never a secret field', () => {
  const ctx = setupTest();
  const digest = ctx.digest('north', '4417');

  expect({ digest, fingerprints: ctx.fingerprints }).toStrictEqual({
    digest: '000fff',
    fingerprints: [{ purpose: 'kernel.input', text: '["garden.relock",{"gate":"north"}]' }],
  });
});
