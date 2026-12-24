import type { FromGuest, GuestQuestion, NixieAnswer } from '@heynixie/computer-wire';

export interface Questions {
  // Null once the connection has closed, or when the answer is for a question of another kind.
  readonly ask: <Kind extends GuestQuestion['kind']>(
    question: Extract<GuestQuestion, { kind: Kind }>,
  ) => Promise<Extract<NixieAnswer, { kind: Kind }> | null>;
  readonly settle: (id: number, answer: NixieAnswer) => void;
  readonly close: () => void;
}

// The questions that one connection waits on.
export function createQuestions(send: (message: FromGuest) => void): Questions {
  const waiting = new Map<number, (answer: NixieAnswer | null) => void>();

  const state = { lastID: 0, isClosed: false };

  return {
    ask: async (question) => {
      if (state.isClosed) {
        return null;
      }

      state.lastID += 1;

      const id = state.lastID;
      const answered = Promise.withResolvers<NixieAnswer | null>();

      waiting.set(id, answered.resolve);

      send({ kind: 'question', id, question });

      const answer = await answered.promise;

      return isAnswerOf(answer, question.kind) ? answer : null;
    },
    settle: (id, answer) => {
      waiting.get(id)?.(answer);
      waiting.delete(id);
    },
    close: () => {
      state.isClosed = true;

      for (const resolve of waiting.values()) {
        resolve(null);
      }

      waiting.clear();
    },
  };
}

function isAnswerOf<Kind extends GuestQuestion['kind']>(
  answer: NixieAnswer | null,
  kind: Kind,
): answer is Extract<NixieAnswer, { kind: Kind }> {
  return answer?.kind === kind;
}
