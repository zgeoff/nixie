import { SendRefusedError } from '@heynixie/kernel';
import { parseMail } from '@heynixie/mail-text';
import type { ParsedMail } from '@heynixie/mail-text';
import { z } from 'zod';
import type { HostMail, MailHost, OutgoingMail, Outside, SentMail } from '../types.ts';

interface TakenMail extends SentMail, OutgoingMail {
  readonly mail: ParsedMail;
}

export interface TestMailHost {
  readonly host: MailHost;

  // The mails that the service took, in order.
  readonly sent: TakenMail[];
  readonly sendAttempts: number;

  // Puts a mail in the inbox.
  readonly deliver: (mail: HostMail) => void;

  // How it answers each send: it takes the mail, refuses it, takes it or loses it and says nothing.
  readonly answers: {
    sends: 'taken' | 'refused' | 'taken-in-silence' | 'lost-in-silence';

    // Whether it answers when nixie looks for a mail that it sent.
    findsSent: boolean;

    // What happens once it took a mail, before nixie hears of it.
    onTaken?: () => void;
  };

  // Why the next polls fail, or null while they work, and what happens once one was answered.
  readonly polls: { failure: Error | null; onRead?: () => void };

  // The cursor that each poll asked from, and begin for a first one.
  readonly asked: unknown[];

  // The host that answers from now on, or null for the one known ahead. With isNamedByAnswer, each call
  // first asks the one known ahead.
  readonly region: { origin: string | null; isNamedByAnswer: boolean };

  // Forgets every place that it gave, so the next poll lists the whole inbox again.
  readonly loseCursors: () => void;
}

const ORIGIN = 'https://api.mail.example';
const PAGE = 50;
const cursorSchema = z.object({ era: z.int(), place: z.int() });

// A mail service that lives in memory, and is reached over the network that it is given.
export function createTestMailHost(): TestMailHost {
  const sent: TakenMail[] = [];
  const inbox: HostMail[] = [];
  const asked: unknown[] = [];
  const answers: TestMailHost['answers'] = { sends: 'taken', findsSent: true };
  const polls: TestMailHost['polls'] = { failure: null };
  const region: TestMailHost['region'] = { origin: null, isNamedByAnswer: false };
  const life = { era: 1 };
  let sendAttempts = 0;

  const visit = async (out: Outside, method: 'GET' | 'POST') => {
    if (region.isNamedByAnswer) {
      await out.network.fetch(`${ORIGIN}/session`, { secret: out.secret, signal: out.signal });
    }

    await out.network.fetch(`${region.origin ?? ORIGIN}/mail`, {
      method,
      secret: out.secret,
      signal: out.signal,
    });
  };

  const host: MailHost = {
    origins: [ORIGIN],
    hostSuffixes: ['.api.mail.example'],
    begin: async (out) => {
      asked.push('begin');

      if (polls.failure !== null) {
        throw polls.failure;
      }

      await visit(out, 'GET');

      return { era: life.era, place: inbox.length };
    },
    readChanges: async (out, cursor) => {
      const place = cursorSchema.parse(cursor);

      asked.push(place);

      if (polls.failure !== null) {
        throw polls.failure;
      }

      await visit(out, 'GET');

      const from = place.era === life.era ? place.place : 0;
      const mails = inbox.slice(from, from + PAGE);

      polls.onRead?.();

      return {
        cursor: { era: life.era, place: from + mails.length },
        mails,
        hasMore: from + mails.length < inbox.length,
      };
    },
    send: async (out, mail) => {
      sendAttempts += 1;

      if (answers.sends === 'refused') {
        throw new SendRefusedError('The mail service does not take this mail.', {
          changed: 'nothing',
        });
      }

      const known = sent.find((taken) => taken.messageID === mail.messageID);

      if (known !== undefined) {
        return { hostID: known.hostID };
      }

      await visit(out, 'POST');

      const taken = {
        ...mail,
        hostID: `sent-${String(sent.length + 1)}`,
        mail: parseMail(mail.raw),
      };

      if (answers.sends !== 'lost-in-silence') {
        sent.push(taken);
        answers.onTaken?.();
      }

      if (answers.sends !== 'taken') {
        await waitForAbort(out.signal);
      }

      return { hostID: taken.hostID };
    },
    readSent: async (out, messageID) => {
      if (!answers.findsSent) {
        return waitForAbort(out.signal);
      }

      await visit(out, 'GET');

      const found = sent.find((taken) => taken.messageID === messageID);

      return found === undefined ? null : { hostID: found.hostID };
    },
  };

  return {
    host,
    sent,
    get sendAttempts() {
      return sendAttempts;
    },
    deliver: (mail) => {
      inbox.push(mail);
    },
    answers,
    polls,
    asked,
    region,
    loseCursors: () => {
      life.era += 1;
    },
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
