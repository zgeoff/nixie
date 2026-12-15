import { expect, test } from 'bun:test';
import { buildToolRegistry } from '../build-tool-registry';
import { buildMockJsonToolDefinition } from '../test-utils/build-mock-json-tool-definition';
import { testToolTextValues } from '../test-utils/test-tool-text-values';
import { findToolDeclaration } from './find-tool-declaration';

function setupTest() {
  const registry = buildToolRegistry(
    [
      buildMockJsonToolDefinition({
        name: 'jobs_start',
        declaration: { effects: ['read'] },
        variants: {
          pick: () => 'risky',
          declarations: {
            risky: {
              effects: ['schedule'],
              destinations: [],
              amount: null,
              content: ['query'],
              results: { text: 'owner_data' },
            },
          },
        },
      }),
    ],
    testToolTextValues,
  );

  return { registry };
}

test('it finds the declaration of a tool by its name', () => {
  const ctx = setupTest();

  expect(findToolDeclaration(ctx.registry, 'jobs_start')?.effects).toStrictEqual(['read']);
});

test('it finds the declaration of a variant by the name of its tool and itself', () => {
  const ctx = setupTest();

  expect(findToolDeclaration(ctx.registry, 'jobs_start/risky')).toStrictEqual({
    effects: ['schedule'],
    destinations: [],
    amount: null,
    content: ['query'],
    results: { text: 'owner_data' },
  });
});

test.each(['jobs_start/ghost', 'shell/risky', 'shell'])('it finds nothing for %s', (name) => {
  const ctx = setupTest();

  expect(findToolDeclaration(ctx.registry, name)).toBeNull();
});
