import type { ActionResult } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import type { RulesOptions } from '../create-rules.ts';
import { createRules } from '../create-rules.ts';
import type { ConsentOptions } from '../policy/types.ts';
import type { RuleBody } from '../types.ts';
import { buildDeskFeature } from './build-desk-feature.ts';
import { buildTestFetch } from './build-test-fetch.ts';

const YOU = { id: 'owner', label: 'you' };
const ASSISTANT = { id: 'assistant', label: 'the assistant' };

type DeskOptions = Partial<Omit<RulesOptions, 'consent'>> & {
  readonly consent?: Partial<ConsentOptions>;
};

// A host whose assistant runs commands, clicks, opens pages and sends mail under your rules, with
// one mail account.
export async function startDeskHost(options: DeskOptions = {}) {
  const tried: string[] = [];
  const outage = { failures: 0 };

  const moves = new Map<string, string>();

  const contacted: string[] = [];

  const rules = createRules({
    maxMandateHours: 24,
    readZone: () => Promise.resolve('UTC'),
    ...options,
    consent: {
      you: YOU.id,
      widensAccess: 'ask',
      widenByRule: [],
      alwaysAsk: [],
      neverStanding: [],
      tapLevels: 'none',
      isPresent: (presence, level) => presence.evidence === 'fresh' || presence.evidence === level,
      latestWordWins: true,
      questionLimitMs: 72 * 60 * 60 * 1000,
      ...options.consent,
    },
  });

  const testHost = await startTestHost({
    features: [
      rules.feature,
      buildDeskFeature({ tried, outage }),
      buildTestFetch({ moves, contacted }),
    ],
    actors: [YOU, ASSISTANT],
    policy: rules.policy,
    startMs: Date.UTC(2031, 2, 3, 9),
  });

  const you = testHost.host.capability(YOU, [
    'kernel.answer',
    'kernel.questions',
    'rules.change',
    'rules.list',
    'rules.test',
    'desk.add-account',
  ]);

  const assistant = testHost.host.capability(ASSISTANT, [
    'desk.run',
    'desk.click',
    'desk.mail',
    'web.open',
  ]);

  const addAccount = async () => {
    const added = await you.act('desk.add-account', {});

    invariant(added.kind === 'done', `the account was not added: ${added.kind}`);

    return added.value.account;
  };

  const readCards = async () => {
    const listed = await you.act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', `the cards were not read: ${listed.kind}`);

    return listed.value;
  };

  const answer = async (asked: ActionResult, choice: 'approve' | 'reject') => {
    invariant(asked.kind === 'asked', `nothing was asked: ${asked.kind}`);

    const cards = await readCards();

    const card = cards.find((open) => open.id === asked.questionID);

    invariant(card?.description.kind === 'drawn', 'the card is open');

    return you.act('kernel.answer', {
      questionID: card.id,
      choice,
      seenDescriptionVersion: card.description.version,
    });
  };

  return {
    testHost,
    rules,
    clock: testHost.clock,
    you,
    assistant,
    tried,
    outage,
    moves,
    contacted,
    addAccount,
    readCards,
    answer,
    writeRule: (body: RuleBody) => you.act('rules.change', { kind: 'write', body }),
  };
}
