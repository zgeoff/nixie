import type { Asked, Listener, ListenerContext } from '../types.ts';

const ORIGIN = 'https://listener.example';

type Answer = (asked: Asked, context: ListenerContext) => Promise<string>;

// A listener that answers what the test says, and keeps what it was asked, in order.
export function createScriptedListener() {
  const asked: Asked[] = [];

  const script: { answer: Answer } = {
    answer: () => Promise.resolve('Someone counts to four.'),
  };

  const listener: Listener = {
    name: 'Fern Ear',
    origin: ORIGIN,
    keySites: {
      origins: [ORIGIN],
      methods: ['POST'],
      placement: { kind: 'header', header: 'x-fern-key' },
    },
    defaults: { model: 'fern-ear-1', dollarsPerSecond: 0.001, dollarsPerQuestion: 0.01 },
    ask: async (question, context) => {
      asked.push(question);

      const answer = await script.answer(question, context);

      return { answer, isCutOff: false };
    },
  };

  return {
    listener,
    asked,
    answerWith: (answer: Answer) => {
      script.answer = answer;
    },
  };
}
