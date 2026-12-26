import { SendRefusedError } from '@heynixie/kernel';
import { z } from 'zod';
import type { Message } from './message-schema.ts';
import { readMessages } from './read-messages.ts';
import type { Outside } from './types.ts';

interface TwilioOptions {
  // Such as https://api.twilio.com.
  readonly origin: string;

  // 100 when left out.
  readonly pageSize?: number;
}

interface Text {
  readonly from: string;
  readonly to: string;
  readonly body: string;
}

interface ArrivedQuery {
  readonly number: string;
  readonly sinceMs: number;
}

interface Account {
  readonly accountID: string;
  readonly keyID: string;
}

const createdSchema = z.object({ sid: z.string().min(1) });

// Twilio stamps each message to the second.
const CLOCK_STEP_MS = 1000;

// Twilio lists by the sent time, newest first, and a message that it still queues has none. So a look
// for a sent text goes on until a whole page is this much older.
const ORDER_SLACK_MS = 60_000;

// A message with no time reads as the newest, so a look never stops at it.
const NO_TIME = Number.POSITIVE_INFINITY;

// The texts of a phone number at Twilio, over its Messages API. nixie asks for what arrived, so it needs
// no address that the internet can reach.
export function createTwilioTexts(options: TwilioOptions) {
  const pageSize = String(options.pageSize ?? 100);

  const buildListURL = (out: Outside) =>
    `${options.origin}${buildAccountPath(out.accountID)}Messages.json`;

  return {
    origin: options.origin,
    forms: {
      accountID: {
        pattern: /^AC[\da-fA-F]{32}$/u,
        hint: 'paste the Account SID, which is AC and 32 letters a to f and digits',
      },
      keyID: {
        pattern: /^SK[\da-fA-F]{32}$/u,
        hint: 'paste the SID of an API key, which is SK and 32 letters a to f and digits',
      },
    },
    placeKey: (account: Account) =>
      ({
        origins: [options.origin],
        paths: [buildAccountPath(account.accountID)],
        methods: ['GET', 'POST'],
        placement: { kind: 'basic', user: account.keyID },
      }) as const,
    sendText: async (out: Outside, text: Text) => {
      const reply = await out.network.fetch(buildListURL(out), {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ To: text.to, From: text.from, Body: text.body }).toString(),
        signal: out.signal,
        secret: out.secret,
      });

      // Twilio makes nothing on a client error other than a rate limit. Any other answer may follow a
      // text that went out.
      if (reply.status >= 400 && reply.status < 500 && reply.status !== 429) {
        const refusal = await readRefusal(reply);

        throw new SendRefusedError(refusal, { changed: 'nothing' });
      }

      if (!reply.ok) {
        throw new Error(`Twilio answered ${String(reply.status)} to a text`);
      }

      const answer: unknown = await reply.json();

      const created = createdSchema.parse(answer);

      return { providerID: created.sid };
    },
    readSentTexts: async (out: Outside, text: Text, sinceMs: number) => {
      // A filter on the sent time would miss a message that Twilio still queues.
      const messages = await readMessages(out, {
        url: buildListURL(out),
        search: new URLSearchParams({ From: text.from, To: text.to, PageSize: pageSize }),
        isLast: (page) =>
          page.length > 0 &&
          page.every((message) => toCreatedAtMs(message) < sinceMs - ORDER_SLACK_MS),
      });

      return messages.flatMap((message) => {
        const createdAtMs = toCreatedAtMs(message);

        const isWanted =
          message.direction.startsWith('outbound') &&
          message.body === text.body &&
          createdAtMs !== NO_TIME &&
          createdAtMs + CLOCK_STEP_MS > sinceMs;

        return isWanted && message.sid !== null ? [{ providerID: message.sid, createdAtMs }] : [];
      });
    },
    listArrived: async (out: Outside, query: ArrivedQuery) => {
      const messages = await readMessages(out, {
        url: buildListURL(out),
        search: new URLSearchParams({
          To: query.number,
          PageSize: pageSize,

          // Twilio takes a day here, in GMT.
          'DateSent>=': new Date(query.sinceMs).toISOString().slice(0, 10),
        }),

        // A text can be sent on long after Twilio took it in, so an old one may lie among newer ones.
        isLast: (page) =>
          page.length > 0 && page.every((message) => toSentAtMs(message) < query.sinceMs),
      });

      return messages
        .flatMap((message) => toArrivedText(message))
        .filter((text) => text.receivedAtMs >= query.sinceMs)
        .toSorted((left, right) => left.receivedAtMs - right.receivedAtMs);
    },
  };
}

function buildAccountPath(accountID: string): string {
  return `/2010-04-01/Accounts/${accountID}/`;
}

const refusalSchema = z.object({ message: z.string().min(1) });
const REFUSAL_CHARS = 300;

// Twilio's own words for why it made nothing.
async function readRefusal(reply: Response): Promise<string> {
  const answer: unknown = await reply.json().catch(() => null);

  const refusal = refusalSchema.safeParse(answer);

  return refusal.success
    ? refusal.data.message.slice(0, REFUSAL_CHARS)
    : `Twilio answered ${String(reply.status)}`;
}

// The sent time comes second, because a message that Twilio still queues has none.
function toCreatedAtMs(message: Message): number {
  const createdAtMs = Date.parse(message.date_created ?? message.date_sent ?? '');

  return Number.isFinite(createdAtMs) ? createdAtMs : NO_TIME;
}

function toSentAtMs(message: Message): number {
  const sentAtMs = Date.parse(message.date_sent ?? '');

  return Number.isFinite(sentAtMs) ? sentAtMs : NO_TIME;
}

// A text counts from when Twilio took it in. Its sent time is the carrier's, and can lie before a wait
// that the text came after.
function toArrivedText(message: Message) {
  const receivedAtMs = toCreatedAtMs(message);

  return message.direction === 'inbound' && message.sid !== null && receivedAtMs !== NO_TIME
    ? [
        {
          providerID: message.sid,
          from: message.from ?? 'unknown',
          body: message.body ?? '',
          receivedAtMs,
          precisionMs: CLOCK_STEP_MS,
        },
      ]
    : [];
}
