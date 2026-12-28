import type { ActionResult, KernelPorts, SubjectID } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { FindActor } from '@heynixie/kernel/test-utils';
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

  // for a test that reads the cards that wait. A host with ports can't crash, because the crashed one
  // keeps them.
  readonly ports?: KernelPorts;

  // The agents added beside the assistant.
  readonly findActor?: FindActor;
};

interface CardAnswer {
  readonly choice: 'approve' | 'reject';
  readonly edits?: readonly { readonly path: readonly string[]; readonly value: unknown }[];
}

// A host whose assistant runs commands, clicks, opens pages and sends mail under your rules, with
// one mail account.
export async function startDeskHost(settings: DeskOptions = {}) {
  const { ports, findActor, ...options } = settings;
  const tried: string[] = [];
  const ran: string[] = [];
  const outage = { failures: 0 };

  const moves = new Map<string, string>();

  const contacted: string[] = [];

  // Everything a process builds as it starts, so a crash can start the next one on new parts.
  const createParts = () => {
    const rules = createRules({
      maxMandateHours: 24,
      grants: null,
      readZone: () => Promise.resolve('UTC'),
      waiting: {
        readQuestions: ports?.readWaitingQuestions ?? (() => Promise.resolve([])),
        leavesOut: ['web.open'],
      },
      ...options,
      consent: {
        you: YOU.id,
        widensAccess: 'ask',
        widenByRule: [],
        alwaysAsk: [],
        neverAsk: [],
        neverStanding: [],
        leftOutOfOfferedRules: [],
        tapLevels: 'none',
        isPresent: (presence, level) =>
          presence.evidence === 'every-time' || presence.evidence === level,
        latestWordWins: true,
        questionLimitMs: 72 * 60 * 60 * 1000,
        ...options.consent,
      },
    });

    const features = [
      rules.feature,
      buildDeskFeature({ tried, ran, outage }),
      buildTestFetch({ moves, contacted }),
    ] as const;

    return { rules, features };
  };

  interface Running {
    parts: ReturnType<typeof createParts>;

    // Runs before the rules judge an action, so a test can crash nixie there.
    onJudged: (operation: string) => void;
  }

  // The host binds to these ports once, so each reads the parts of the process that runs now.
  const running: Running = { parts: createParts(), onJudged: () => {} };

  const testHost = await startTestHost({
    features: running.parts.features,
    actors: [YOU, ASSISTANT],
    ...(ports === undefined ? {} : { ports }),
    ...(findActor === undefined ? {} : { findActor }),
    policy: (wired, input) => {
      running.onJudged(input.operation);

      return running.parts.rules.policy(wired, input);
    },
    readIsWorkResolved: (wired, work) => running.parts.rules.readIsWorkResolved(wired, work),
    onAnswered: (wired, answered) => running.parts.rules.recordAnswer(wired, answered),
    startMs: Date.UTC(2031, 2, 3, 9),
  });

  const openHost = (host: typeof testHost) => ({
    testHost: host,
    you: host.host.capability(YOU, [
      'kernel.answer',
      'kernel.forget',
      'kernel.pause',
      'kernel.questions',
      'kernel.resume',
      'rules.change',
      'rules.end-mandate',
      'rules.list',
      'rules.test',
      'desk.add-account',
    ]),
    assistant: host.host.capability(ASSISTANT, [
      'desk.run',
      'desk.click',
      'desk.mail',
      'desk.print',
      'desk.clear',
      'web.open',
    ]),
  });

  const open = { ...openHost(testHost) };

  const addAccount = async () => {
    const added = await open.you.act('desk.add-account', {});

    invariant(added.kind === 'done', `the account was not added: ${added.kind}`);

    return added.value.account;
  };

  const readCards = async () => {
    const listed = await open.you.act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', `the cards were not read: ${listed.kind}`);

    return listed.value;
  };

  const answerCard = async (questionID: string, given: CardAnswer) => {
    const cards = await readCards();

    const card = cards.find((waiting) => waiting.id === questionID);

    invariant(card?.description.kind === 'drawn', 'the card is open');

    return open.you.actByName('kernel.answer', {
      questionID: card.id,
      ...given,
      seenDescriptionVersion: card.description.version,
    });
  };

  const answer = (asked: ActionResult, choice: CardAnswer['choice']) => {
    invariant(asked.kind === 'asked', `nothing was asked: ${asked.kind}`);

    return answerCard(asked.questionID, { choice });
  };

  return {
    get testHost() {
      return open.testHost;
    },
    get rules() {
      return running.parts.rules;
    },
    get you() {
      return open.you;
    },
    get assistant() {
      return open.assistant;
    },
    clock: testHost.clock,
    tried,
    ran,
    outage,
    moves,
    contacted,
    addAccount,
    readCards,
    answer,
    answerCard,

    // Ends the work of an added agent, as the retirement of its profile does.
    retireAgent: (agentID: string) =>
      open.testHost.write(running.parts.features[1], (tx) =>
        tx.stopCause({ type: 'desk.agent', id: agentID }),
      ),
    writeRule: (body: RuleBody) => open.you.act('rules.change', { kind: 'write', body }),

    // Has the assistant run a command, and answers its card.
    answerRun: async (command: string, choice: CardAnswer['choice'] = 'approve') => {
      const asked = await open.assistant.act('desk.run', { command });

      await answer(asked, choice);

      return asked;
    },

    // Has the assistant send a mail from the account, and answers its card.
    answerMail: async (from: SubjectID<'desk.account'>, to: string) => {
      const asked = await open.assistant.act('desk.mail', { from, to });

      await answer(asked, 'approve');

      return asked;
    },

    // Does one round of suggesting rules, and gives the cards of the suggestions that wait.
    runSuggestRound: async () => {
      await open.testHost.runWorker('rules.suggest-round');

      const cards = await readCards();

      return cards.filter((card) => card.operation === 'rules.suggest');
    },

    onJudged: (work: (operation: string) => void) => {
      running.onJudged = work;
    },

    // Kills the host and starts the next one on the same store.
    crash: async () => {
      const parts = createParts();

      const next = await open.testHost.crash(parts.features);

      running.parts = parts;

      Object.assign(open, openHost(next));
    },
  };
}
