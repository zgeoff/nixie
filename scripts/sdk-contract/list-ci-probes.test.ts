import { expect, test } from 'bun:test';
import { listCIProbes } from './list-ci-probes.ts';

test('it keeps every probe of the folder except the model-grant probe', () => {
  const files = [
    'evals/sdk-contract/end-turn.model-api.test.ts',
    'evals/sdk-contract/model-grant.model-api.test.ts',
    'evals/sdk-contract/tool-list.model-api.test.ts',
  ];

  expect(listCIProbes(files)).toStrictEqual([
    'evals/sdk-contract/end-turn.model-api.test.ts',
    'evals/sdk-contract/tool-list.model-api.test.ts',
  ]);
});

test('it drops files that are not probes of the folder', () => {
  const files = [
    'evals/sdk-contract/helpers.ts',
    'evals/sdk-contract/end-turn.test.ts',
    'guests/conversation/src/memory-index/run-pinned-change-turns.model-api.test.ts',
  ];

  expect(listCIProbes(files)).toStrictEqual([]);
});
