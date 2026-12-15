import { expect, test } from 'bun:test';
import { actionAnsweredCodec } from './action-answered-codec';

test.each(['read', 'act'] as const)(
  'it decodes an answer whose older release trusted the place at %s',
  (trust) => {
    const payload = {
      proposalID: 'proposal-1',
      shortID: 'k3p9m2x7qa',
      answer: 'approved' as const,
      identityID: 'identity-1',
      choice: 'approve' as const,
      trust,
    };

    expect(actionAnsweredCodec.decode(payload)).toStrictEqual(payload);
  },
);

test('it decodes an answer that marked the place known', () => {
  const payload = {
    proposalID: 'proposal-1',
    shortID: 'k3p9m2x7qa',
    answer: 'approved' as const,
    identityID: 'identity-1',
    choice: 'approve' as const,
    markedKnown: true as const,
  };

  expect(actionAnsweredCodec.decode(payload)).toStrictEqual(payload);
});
