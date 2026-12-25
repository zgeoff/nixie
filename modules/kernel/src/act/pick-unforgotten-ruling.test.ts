import { expect, test } from 'bun:test';
import { pickUnforgottenRuling } from './pick-unforgotten-ruling.ts';

test('it keeps a ruling whole when the forget erased nothing that it copied', () => {
  const ruled = {
    ruling: { kind: 'allow', reason: { text: 'the tide rule', credits: [] } },
    cardContacts: {
      fields: [],
      contacts: [{ origin: 'https://tide.example', within: null }],
      reads: [{ type: 'harbour.pier', id: 'pier-1' }],
    },
  } as const;

  expect(pickUnforgottenRuling(ruled, [{ type: 'harbour.pier', id: 'pier-2' }])).toStrictEqual(
    ruled,
  );
});

test('it keeps the verdict and the credits alone when the forget erased what the ruling copied', () => {
  const credits = [{ item: { type: 'rules.rule', id: 'rule-1' }, version: 3 }];

  const ruled = {
    ruling: { kind: 'allow', reason: { text: 'tide.example is a harbour site', credits } },
    cardContacts: {
      fields: [],
      contacts: [{ origin: 'https://tide.example', within: null }],
      reads: [{ type: 'harbour.pier', id: 'pier-1' }],
    },
  } as const;

  expect(pickUnforgottenRuling(ruled, [{ type: 'harbour.pier', id: 'pier-1' }])).toStrictEqual({
    ruling: {
      kind: 'allow',
      reason: { text: 'The reason for this ruling was forgotten.', credits },
    },
    cardContacts: { fields: [], contacts: [], reads: [] },
  });
});
