import type { SealedSecret, WiredRead } from '@heynixie/kernel';
import { createTestAccounts } from '@heynixie/secrets/test-utils';
import type { Asked, Listener, ListenerContext, Listening } from '../types.ts';

const ORIGIN = 'https://listener.example';

const sites = {
  origins: [ORIGIN],
  methods: ['POST'],
  placement: { kind: 'header', header: 'x-fern-key' },
} as const;

type Answer = (
  asked: Asked,
  context: ListenerContext & { secret: SealedSecret },
) => Promise<string>;

export function createScriptedListener() {
  const asked: Asked[] = [];
  const script: { answer: Answer } = { answer: () => Promise.resolve('Someone counts to four.') };

  const create = () => {
    const accounts = createTestAccounts([sites]);
    const connectionID = 'forest';

    const resolve = async (wired: WiredRead, grantID?: string): Promise<Listening | null> => {
      const current = await accounts.resolve(wired, connectionID, grantID);

      if (current === null) {
        return null;
      }

      return {
        grantID: current.grantID,
        label: 'Fern Ear',
        connectionID,
        revision: current.revision,
        origin: ORIGIN,
        provider: 'fern',
        uses: [],
        ask: (question, context) => {
          asked.push(question);

          return script.answer(question, { ...context, secret: current.secret });
        },
      };
    };

    const listener: Listener = {
      providerID: 'fern',
      name: 'Fern Ear',
      origin: ORIGIN,
      defaults: { model: 'fern-ear-1', dollarsPerSecond: 0.001, dollarsPerQuestion: 0.01 },
      quote: (seconds, values) => values.dollarsPerQuestion + seconds * values.dollarsPerSecond,
      describe: (_wired, id) =>
        Promise.resolve({
          provider: 'Fern',
          providerID: 'fern',
          label: 'Fern Ear',
          origin: id === connectionID ? ORIGIN : null,
          uses: [],
          basis: id,
          defaults: listener.defaults,
        }),
      resolve: (wired, values) =>
        values.connectionID === connectionID ? resolve(wired) : Promise.resolve(null),
      resolveQueued: (wired, grantID) => resolve(wired, grantID),
    };

    return { listener, accounts, sites, connectionID };
  };

  return {
    asked,
    create,
    answerWith: (answer: Answer) => {
      script.answer = answer;
    },
  };
}
