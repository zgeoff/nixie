import { expect, test } from 'bun:test';
import { toSitesRead } from './to-sites-read.ts';

test('it reads the sites that a payload seals', () => {
  const sites = {
    origins: ['https://shed.test'],
    methods: ['GET' as const],
    placement: { kind: 'query' as const, name: 'key' },
  };

  expect(toSitesRead({ kind: 'present', payload: { sites } })).toStrictEqual({
    kind: 'own',
    sites,
  });
});

test.each([
  ['an erased payload', { kind: 'erased', why: null }],
  ['a damaged payload', { kind: 'damaged', detail: 'the seal is broken' }],
  [
    'sites with a field it does not know',
    {
      kind: 'present',
      payload: {
        sites: {
          origins: ['https://shed.test'],
          methods: ['GET'],
          placement: { kind: 'query', name: 'key' },
          untilMs: 9,
        },
      },
    },
  ],
] as const)('it reads %s as lost, so the secret goes nowhere', (_name, opened) => {
  expect(toSitesRead(opened)).toStrictEqual({ kind: 'lost' });
});
