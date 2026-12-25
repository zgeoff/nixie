import { defineFeature, done } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createRules } from '../create-rules.ts';

type Tap = 'none' | 'recent' | 'every-time';

// A host whose assistant lends a neighbour the key of the shed through a lock service that never
// answers. Lending widens access, so it always asks, and an approval takes a recent tap.
export async function startLendingHost() {
  const kit = defineFeature<object>()({
    name: 'shed',
    subjects: { loan: { shortIDPrefix: 'lon', forget: 'plain' } },
    migrations: [],
  });

  const attempts: string[] = [];

  const lend = kit.operation({
    description: 'Lends the key of the shed.',
    input: z.object({ to: z.string() }),
    output: z.null(),
    impact: () => ({
      changesData: true,
      undoable: false,
      destinations: [{ kind: 'service', id: 'lock.test' }],
      widensAccess: true,
      uses: [],
      price: 0,
    }),
    describe: (input) => ({ sentence: `Lend the key to ${input.to}`, fields: [] }),
    apply: (tx, input) => tx.send({ to: input.to }),
    send: {
      intent: z.object({ to: z.string() }),
      retry: { kind: 'never' },
      attempt: (intent) => {
        attempts.push(intent.to);

        return Promise.reject(new Error('the lock did not answer'));
      },
      record: (_tx, _intent, outcome) => {
        const ended = outcome.kind === 'done' ? done(null) : undefined;

        return Promise.resolve(ended);
      },
    },
  });

  const rules = createRules({
    maxMandateHours: 24,
    grants: null,
    consent: {
      you: 'owner',
      widensAccess: 'ask',
      widenByRule: [],
      alwaysAsk: [],
      neverAsk: [],
      neverStanding: [],
      leftOutOfOfferedRules: [],
      tapLevels: {},
      isPresent: (presence, level) => presence.evidence === level,
      latestWordWins: true,
      questionLimitMs: 86_400_000_000,
    },
    placeLists: {},
    readZone: () => Promise.resolve('UTC'),
  });

  const testHost = await startTestHost({
    features: [rules.feature, kit.feature({ operations: { 'shed.lend': lend } })],
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
    ],
    policy: rules.policy,
  });

  const you = testHost.host.capability(
    { id: 'owner', label: 'you' },
    ['kernel.questions', 'kernel.answer'],
    { transport: 'page' },
  );

  const readCard = async () => {
    const listed = await you.act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', listed.kind);

    return listed.value[0];
  };

  const answer = async (choice: string, tap: Tap) => {
    const card = await readCard();

    invariant(card?.description.kind === 'drawn', 'a card waits');

    const options = tap === 'none' ? {} : { presence: { transport: 'page', evidence: tap } };

    return you.act(
      'kernel.answer',
      {
        questionID: card.id,
        choice,
        seenDescriptionVersion: card.description.version,
      },
      options,
    );
  };

  return {
    attempts,
    answer,
    readCard,

    // Lends the key with your approval, and waits until nixie asks what became of it.
    loseLoan: async () => {
      const assistant = testHost.host.capability({ id: 'assistant', label: 'the assistant' }, [
        'shed.lend',
      ]);

      await assistant.act('shed.lend', { to: 'the neighbour' });

      await answer('approve', 'recent');

      await waitFor(async () => {
        testHost.clock.advance(1000);

        const card = await readCard();

        invariant(card?.reason.kind === 'unknown-send', 'nixie asks about the lost loan');
      });
    },
  };
}
