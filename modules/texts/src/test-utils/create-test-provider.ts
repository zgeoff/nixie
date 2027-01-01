import { SendRefusedError } from '@heynixie/kernel';
import type { ArrivedText, OutgoingText, SentText, TextProvider } from '../types.ts';

interface HeldText extends OutgoingText, SentText {}

export interface TestProvider extends TextProvider {
  // The texts that the provider took, in order.
  readonly sent: HeldText[];
  readonly sendAttempts: number;

  // Puts a text on the list of those that came to a number.
  readonly deliver: (text: ArrivedText & { readonly to: string }) => void;

  // How it answers each send: it takes the text, refuses it, takes it or loses it and says nothing, or
  // loses it and says that it broke.
  readonly answers: {
    sends: 'taken' | 'refused' | 'taken-in-silence' | 'lost-in-silence' | 'broken';

    // Whether it answers when nixie looks for a text that it sent.
    findsSent: boolean;

    // What happens while nixie looks, before the answer.
    onLook?: () => Promise<void>;
  };

  // Why the next listings fail, or null while they work, and what happens once one was read.
  readonly listing: { failure: Error | null; onListed?: () => void };

  // The oldest time that each listing asked for.
  readonly asked: number[];
}

// A phone provider that lives in memory. nowMs stamps each text it takes, to the whole second.
export function createTestProvider(nowMs: () => number): TestProvider {
  const sent: HeldText[] = [];
  const arrived: (ArrivedText & { readonly to: string })[] = [];
  const answers: TestProvider['answers'] = { sends: 'taken', findsSent: true };
  const listing: TestProvider['listing'] = { failure: null };
  const asked: number[] = [];
  let sendAttempts = 0;

  return {
    origin: 'https://phone.example',
    forms: {
      accountID: { pattern: /^AC\d{4}$/u, hint: 'the account ID is AC and 4 digits' },
      keyID: { pattern: /^SK\d{4}$/u, hint: 'the key ID is SK and 4 digits' },
    },
    placeKey: (account) => ({
      origins: ['https://phone.example'],
      paths: [`/${account.accountID}/`],
      methods: ['GET', 'POST'],
      placement: { kind: 'basic', user: account.keyID },
    }),
    sendText: async (out, text) => {
      sendAttempts += 1;

      if (answers.sends === 'refused') {
        throw new SendRefusedError('The number is not a mobile number.', { changed: 'nothing' });
      }

      if (answers.sends === 'broken') {
        throw new Error('the provider answered 500');
      }

      const taken = {
        ...text,
        providerID: `SM${String(sent.length + 1)}`,
        createdAtMs: Math.floor(nowMs() / 1000) * 1000,
      };

      if (answers.sends !== 'lost-in-silence') {
        sent.push(taken);
      }

      if (answers.sends !== 'taken') {
        await waitForAbort(out.signal);
      }

      return { providerID: taken.providerID };
    },
    readSentTexts: async (out, text, sinceMs) => {
      await answers.onLook?.();

      return answers.findsSent
        ? sent.filter(
            (held) =>
              held.to === text.to && held.body === text.body && held.createdAtMs + 1000 > sinceMs,
          )
        : waitForAbort(out.signal);
    },
    listArrived: (_out, query) => {
      asked.push(query.sinceMs);

      if (listing.failure !== null) {
        return Promise.reject(listing.failure);
      }

      listing.onListed?.();

      return Promise.resolve(
        arrived
          .filter((text) => text.to === query.number && text.receivedAtMs >= query.sinceMs)
          .map((text) => ({
            providerID: text.providerID,
            from: text.from,
            body: text.body,
            receivedAtMs: text.receivedAtMs,
            precisionMs: text.precisionMs,
          })),
      );
    },
    sent,
    get sendAttempts() {
      return sendAttempts;
    },
    deliver: (text) => {
      arrived.push(text);
    },
    answers,
    listing,
    asked,
  };
}

function waitForAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    signal.addEventListener(
      'abort',
      () => {
        reject(new Error('no answer came'));
      },
      { once: true },
    );
  });
}
