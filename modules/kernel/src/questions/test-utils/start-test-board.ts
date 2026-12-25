import invariant from 'tiny-invariant';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { ActionID, AnsweredAsk, Edit, PolicyInput, Ruling, WiredTx } from '../../types.ts';
import type { PinnedCard } from './build-test-board.ts';
import { buildTestBoard } from './build-test-board.ts';

// What a test sees of the board, and what it makes the board, the hook and the rules do.
interface Outside {
  readonly applied: PinnedCard[];
  readonly heard: AnsweredAsk[];
  prepare: (signal: AbortSignal) => Promise<void>;
  check: (text: string) => void;
  hear: (wired: WiredTx) => Promise<void>;

  // The word that the rules refuse once an approval asks for it.
  refused: string | null;

  // Whether the passkey behind each answer has ended.
  isSignedOut: boolean;
}

const YOU = { cause: [{ type: 'board.card', id: 'page-1' }] };

// A host whose rules ask before each card is pinned, and tell a hook of every answer. The hook counts
// the answer in the store before it does what the test says.
export async function startTestBoard() {
  const outside: Outside = {
    applied: [],
    heard: [],
    prepare: () => Promise.resolve(),
    check: () => {},
    hear: () => Promise.resolve(),
    refused: null,
    isSignedOut: false,
  };

  const buildBoard = () =>
    buildTestBoard({
      prepare: (signal) => outside.prepare(signal),
      check: (text) => {
        outside.check(text);
      },
      onPinned: (card) => {
        outside.applied.push(card);
      },
    });

  let board = buildBoard();

  const testHost = await startTestHost({
    features: [board.feature],
    startMs: 1_000_000,
    scrubText: (text) => text.replaceAll('violet-key', '[cut]'),
    onAnswered: async (wired, ask) => {
      outside.heard.push(ask);

      await board.count(wired);
      await outside.hear(wired);
    },
    policy: (_wired, input) => Promise.resolve(pickRuling(input, outside)),
  });

  const you = testHost.capability(undefined, YOU);

  const readCard = async () => {
    const listed = await you.act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', listed.kind);

    const [question] = listed.value;

    invariant(question?.description.kind === 'drawn', 'one card waits, drawn');

    return { questionID: question.id, seenDescriptionVersion: question.description.version };
  };

  return {
    outside,
    testHost,
    you,
    readCard,

    // The board built again, for the host that a restart or a crash starts.
    rebuild: () => {
      board = buildBoard();

      return [board.feature] as const;
    },
    pin: async (text: string) => {
      const asked = await you.act('board.pin', { text, place: 'left' });

      invariant(asked.kind === 'asked', asked.kind);

      return asked.actionID;
    },

    // The open questions about a card that uses the place.
    readWaitingOn: (place: string) =>
      testHost.read(board.feature, (tx) =>
        tx.readOpenQuestions({ uses: { type: 'board.place', id: place } }),
      ),
    approve: async (edits: readonly Edit[] = []) => {
      const card = await readCard();

      return you.act('kernel.answer', { ...card, choice: 'approve', edits });
    },
    reject: async (note: string) => {
      const card = await readCard();

      return you.act('kernel.answer', { ...card, choice: 'reject', note });
    },
    readResult: async (actionID: ActionID) => {
      const read = await you.act('kernel.result', { actionID });

      invariant(read.kind === 'done', read.kind);

      return read.value.result;
    },
    readFailing: async () => {
      const status = await you.act('kernel.status', {});

      invariant(status.kind === 'done', status.kind);

      return status.value.failing;
    },
  };
}

function pickRuling(input: PolicyInput, outside: Outside): Ruling {
  if (input.operation === 'board.pin' && input.check.kind === 'new') {
    return {
      kind: 'ask',
      reason: { text: 'pins ask', credits: [], detail: { answerTakes: 'none' } },
    };
  }

  if (input.operation === 'board.pin' && outside.isSignedOut) {
    return {
      kind: 'deny',
      reason: { text: 'that passkey has ended', credits: [] },
      canRetry: true,
    };
  }

  const asked = JSON.stringify(input.input);

  return input.operation === 'board.pin' &&
    outside.refused !== null &&
    asked.includes(outside.refused)
    ? { kind: 'deny', reason: { text: 'not that word', credits: [] } }
    : { kind: 'allow', reason: { text: 'fine', credits: [] } };
}
