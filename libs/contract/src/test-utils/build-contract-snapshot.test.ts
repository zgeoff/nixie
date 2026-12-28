import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { oc } from '@orpc/contract';
import { z } from 'zod';
import { contract } from '../contract/contract.ts';
import { buildContractSnapshot } from './build-contract-snapshot.ts';

test('it matches the committed contract snapshot; run bun run contract:snapshot and review the diff when it fails', async () => {
  const committed: unknown = await Bun.file(
    join(import.meta.dir, '../../contract-snapshot.json'),
  ).json();

  expect(JSON.stringify(buildContractSnapshot(contract), null, 2)).toBe(
    JSON.stringify(committed, null, 2),
  );
});

test('it snapshots each procedure by its dotted path, with its input, output and typed errors', () => {
  const read = oc
    .errors({
      NOT_FOUND: { data: z.object({ noteID: z.string() }) },
      NOT_DONE: {},
      SHELF_CLOSED: {},
    })
    .input(z.object({ noteID: z.string() }))
    .output(z.object({ text: z.string() }));

  const snapshot = buildContractSnapshot({ notes: { read } });

  expect(snapshot).toStrictEqual({
    'notes.read': {
      input: [
        {
          $schema: 'https://json-schema.org/draft/2020-12/schema',
          type: 'object',
          properties: { noteID: { type: 'string' } },
          required: ['noteID'],
        },
      ],
      output: [
        {
          $schema: 'https://json-schema.org/draft/2020-12/schema',
          type: 'object',
          properties: { text: { type: 'string' } },
          required: ['text'],
          additionalProperties: false,
        },
      ],
      errors: {
        NOT_DONE: { status: 409, data: null },
        SHELF_CLOSED: { status: 500, data: null },
        NOT_FOUND: {
          status: 404,
          data: {
            $schema: 'https://json-schema.org/draft/2020-12/schema',
            type: 'object',
            properties: { noteID: { type: 'string' } },
            required: ['noteID'],
            additionalProperties: false,
          },
        },
      },
    },
  });
});

test('it finds a stale snapshot when a procedure gains an input field', () => {
  const input = z.object({ noteID: z.string() });
  const before = buildContractSnapshot({ read: oc.input(input) });
  const changedInput = z.object({ noteID: z.string(), version: z.int() });
  const changed = oc.input(changedInput);

  expect(buildContractSnapshot({ read: changed })).not.toStrictEqual(before);
});
