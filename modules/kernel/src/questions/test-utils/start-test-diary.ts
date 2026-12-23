import invariant from 'tiny-invariant';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import type { ActionID, Answer } from '../../types.ts';
import { buildTestDiary } from './build-test-diary.ts';

// A host where a helper writes and burns pages of the user's diary, and the rules ask each time.
export async function startTestDiary() {
  const diary = buildTestDiary();

  const testHost = await startTestHost({
    features: [diary],
    startMs: 1_000_000,
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'helper', label: 'the helper' },
    ],
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.operation.startsWith('diary.') && input.check.kind === 'new' ? 'ask' : 'allow',
        reason: { text: 'ruled', credits: [] },
      }),
  });

  const you = testHost.capability(undefined, { inspection: true });

  const helper = testHost.host.capability({ id: 'helper', label: 'the helper' }, [
    'diary.write',
    'diary.burn',
    'kernel.result',
  ]);

  const readCard = async () => {
    const listed = await you.act('kernel.questions', { state: 'open' });

    invariant(listed.kind === 'done', listed.kind);

    const [question] = listed.value;

    invariant(question !== undefined, 'one card waits');

    return question;
  };

  const answer = async (given: Omit<Answer, 'questionID' | 'seenDescriptionVersion'>) => {
    const card = await readCard();

    invariant(card.description.kind === 'drawn', 'the card is drawn');

    return testHost.capability().act('kernel.answer', {
      questionID: card.id,
      seenDescriptionVersion: card.description.version,
      ...given,
    });
  };

  return {
    testHost,
    you,
    helper,
    readCard,
    answer,
    write: async (body: string) => {
      const asked = await helper.act('diary.write', { body, book: 'book-1' });

      invariant(asked.kind === 'asked', asked.kind);

      return asked.actionID;
    },
    open: (actionID: ActionID) => you.act('kernel.result', { actionID, showPrivate: true }),
    readOpenedAtMs: (type: 'diary.page' | 'diary.book', id: string) =>
      testHost.read(diary, (tx) => tx.readPrivateOpenedAtMs({ type, id })),
    readWaitingOn: (book: string) =>
      testHost.read(diary, (tx) =>
        tx.readOpenQuestions({ uses: { type: 'diary.book', id: book } }),
      ),
    readOpenings: () => testHost.readKindPayloads('kernel.private-opened'),

    // What every reader of the card and the record gets.
    readReplies: async () => ({
      questions: await you.act('kernel.questions', {}),
      activity: await you.act('kernel.activity', {}),
      open: await you.act('kernel.activity', { state: 'open' }),
      found: await you.act('kernel.activity', { query: 'larkspur' }),
      waiting: await testHost.read(diary, (tx) =>
        tx.readOpenQuestions({ uses: { type: 'diary.book', id: 'book-1' } }),
      ),
      notices: testHost.notices,
    }),
  };
}
