import { match } from 'ts-pattern';
import { z } from 'zod';
import { GMAIL_ORIGIN } from '../../constants.ts';
import type { StandInAPI, StandInRequest } from '../types.ts';
import { buildSeededRaw } from './build-seeded-raw.ts';
import type { MailSeed } from './build-seeded-raw.ts';
import { parseStoredMail } from './parse-stored-mail.ts';
import type { StoredPart } from './parse-stored-mail.ts';

export interface StoredMail {
  readonly id: string;
  readonly threadID: string;
  labels: readonly string[];
  readonly atMs: number;
  readonly raw: Uint8Array;
}

interface DeliveredSeed extends MailSeed {
  readonly threadID?: string;
  readonly labels?: readonly string[];
  readonly atMs?: number;
}

export interface StandInMailbox {
  // Both by Gmail's own ID.
  readonly messages: Map<string, StoredMail>;
  readonly drafts: Map<string, StoredMail>;

  // The ID of each label that you made, by its name.
  readonly labels: Map<string, string>;

  // Puts a mail in the mailbox as one that just came, and returns its ID.
  readonly deliver: (seed?: DeliveredSeed) => string;
  readonly writeDraft: (seed: MailSeed, id?: string) => string;
  readonly listSent: () => readonly StoredMail[];

  // Forgets the changes so far, as Gmail does after about a week.
  readonly dropHistory: () => void;
}

export interface StandInGmail {
  // The mailbox of an account, by its address.
  readonly open: (address: string) => StandInMailbox;
  readonly answer: StandInAPI;

  // nowMs is the time of each mail that comes, and mostOnPage the most that a list gives at once.
  readonly settings: { nowMs: () => number; mostOnPage: number };
}

interface Mailbox extends StandInMailbox {
  readonly address: string;
  readonly history: { readonly id: number; readonly messageID: string }[];
  readonly counts: { next: number; history: number; floor: number };
}

const USERS = `${GMAIL_ORIGIN}/gmail/v1/users/me/`;

// The Gmail API, with a mailbox for each account, which keeps every mail as its raw message.
export function createStandInGmail(): StandInGmail {
  const mailboxes = new Map<string, Mailbox>();

  const settings: StandInGmail['settings'] = {
    nowMs: () => Date.parse('2027-03-01T09:00:00Z'),
    mostOnPage: 500,
  };

  const open = (address: string): Mailbox => {
    const known = mailboxes.get(address);

    if (known !== undefined) {
      return known;
    }

    const made = createMailbox(address, settings);

    mailboxes.set(address, made);

    return made;
  };

  return {
    open,
    settings,
    answer: (request) => {
      if (!request.address.startsWith(USERS)) {
        return null;
      }

      const steps = request.address
        .slice(USERS.length)
        .split('/')
        .map((step) => decodeURIComponent(step));

      return {
        permission: 'gmail',
        answer: () => answerGmail(open(request.account ?? ''), request, steps, settings.mostOnPage),
      };
    },
  };
}

function createMailbox(address: string, settings: StandInGmail['settings']): Mailbox {
  const messages = new Map<string, StoredMail>();
  const drafts = new Map<string, StoredMail>();

  const counts = { next: 0, history: 100, floor: 0 };
  const history: { id: number; messageID: string }[] = [];

  const makeID = (kind: string): string => {
    counts.next += 1;

    return `${kind}${String(counts.next)}`;
  };

  return {
    address,
    messages,
    drafts,
    labels: new Map(),
    history,
    counts,
    deliver: (seed = {}) => {
      const id = makeID('18c');

      messages.set(id, {
        id,
        threadID: seed.threadID ?? `t-${id}`,
        labels: seed.labels ?? ['INBOX', 'UNREAD'],
        atMs: seed.atMs ?? settings.nowMs(),
        raw: buildSeededRaw(seed, id),
      });

      counts.history += 1;

      history.push({ id: counts.history, messageID: id });

      return id;
    },
    writeDraft: (seed, known) => {
      const id = known ?? makeID('r-');

      drafts.set(id, {
        id: `m-${makeID(id)}`,
        threadID: `t-${id}`,
        labels: ['DRAFT'],
        atMs: settings.nowMs(),
        raw: buildSeededRaw(seed, id),
      });

      return id;
    },
    listSent: () => [...messages.values()].filter((mail) => mail.labels.includes('SENT')),
    dropHistory: () => {
      counts.floor = counts.history + 1;
      counts.history += 1;
    },
  };
}

const sendSchema = z.object({ raw: z.string(), threadId: z.string().optional() });

const modifySchema = z.object({
  addLabelIds: z.array(z.string()),
  removeLabelIds: z.array(z.string()),
});

const draftSchema = z.object({ message: sendSchema });

function answerGmail(
  mailbox: Mailbox,
  request: StandInRequest,
  steps: readonly string[],
  mostOnPage: number,
): Response {
  const [kind, id, action, itemID] = steps;
  const query = request.query;

  return match([request.method, kind, id, action])
    .with(['GET', 'profile', undefined, undefined], () =>
      Response.json({
        emailAddress: mailbox.address,
        historyId: String(mailbox.counts.history),
      }),
    )
    .with(['GET', 'history', undefined, undefined], () => answerHistory(mailbox, query, mostOnPage))
    .with(['GET', 'labels', undefined, undefined], () =>
      Response.json({
        labels: [
          ...['INBOX', 'UNREAD', 'SENT'].map((name) => ({ id: name, name, type: 'system' })),
          ...[...mailbox.labels].map(([name, labelID]) => ({ id: labelID, name, type: 'user' })),
        ],
      }),
    )
    .with(['POST', 'labels', undefined, undefined], () => writeLabel(mailbox, request))
    .with(['GET', 'messages', undefined, undefined], () => {
      const found = [...mailbox.messages.values()]
        .filter((mail) => isListed(mail, query))
        .toSorted((left, right) => right.atMs - left.atMs);

      const page = toPage(found, query, mostOnPage);

      return Response.json({
        messages: page.items.map((mail) => ({ id: mail.id, threadId: mail.threadID })),
        ...page.next,
      });
    })
    .with(['POST', 'messages', 'send', undefined], () => {
      const sent = sendSchema.parse(JSON.parse(request.body));
      const mail = writeSent(mailbox, Buffer.from(sent.raw, 'base64url'), sent.threadId);

      return Response.json({ id: mail.id, threadId: mail.threadID, labelIds: mail.labels });
    })
    .with(['GET', 'messages', id, undefined], () => {
      const mail = mailbox.messages.get(id ?? '');

      return mail === undefined ? buildMissing() : Response.json(toMessage(mail, query));
    })
    .with(['GET', 'messages', id, 'attachments'], () => {
      const mail = mailbox.messages.get(id ?? '');

      const part =
        mail === undefined
          ? undefined
          : collectParts(parseStoredMail(mail.raw).root).find(
              (one) => `att-${one.partID}` === itemID,
            );

      return part === undefined
        ? buildMissing()
        : Response.json({
            size: part.bytes.byteLength,
            data: Buffer.from(part.bytes).toString('base64url'),
          });
    })
    .with(['GET', 'threads', id, undefined], () => {
      const mails = listThread(mailbox, id ?? '');

      return mails.length === 0
        ? buildMissing()
        : Response.json({ id, messages: mails.map((mail) => toMessage(mail, query)) });
    })
    .with(['POST', 'threads', id, 'modify'], () => {
      const mails = listThread(mailbox, id ?? '');
      const change = modifySchema.parse(JSON.parse(request.body));

      for (const mail of mails) {
        mail.labels = [...new Set([...mail.labels, ...change.addLabelIds])].filter(
          (label) => !change.removeLabelIds.includes(label),
        );
      }

      return mails.length === 0 ? buildMissing() : Response.json({ id });
    })
    .with(['GET', 'drafts', undefined, undefined], () => {
      const found = [...mailbox.drafts].filter(([, mail]) => isListed(mail, query));

      return Response.json({ drafts: found.map(([draftID, mail]) => toDraftRef(draftID, mail)) });
    })
    .with(['POST', 'drafts', undefined, undefined], () => {
      const draft = draftSchema.parse(JSON.parse(request.body)).message;

      mailbox.counts.next += 1;

      const draftID = `r-${String(mailbox.counts.next)}`;

      const mail: StoredMail = {
        id: `m-${draftID}`,
        threadID: draft.threadId ?? `t-${draftID}`,
        labels: ['DRAFT'],
        atMs: 0,
        raw: Buffer.from(draft.raw, 'base64url'),
      };

      mailbox.drafts.set(draftID, mail);

      return Response.json(toDraftRef(draftID, mail));
    })
    .with(['GET', 'drafts', id, undefined], () => {
      const mail = mailbox.drafts.get(id ?? '');

      return mail === undefined
        ? buildMissing()
        : Response.json({ id, message: toMessage(mail, query) });
    })
    .with(['DELETE', 'drafts', id, undefined], () =>
      mailbox.drafts.delete(id ?? '') ? new Response(null, { status: 204 }) : buildMissing(),
    )
    .otherwise(() => buildMissing());
}

function answerHistory(mailbox: Mailbox, query: URLSearchParams, mostOnPage: number): Response {
  const start = Number(query.get('startHistoryId'));

  if (start < mailbox.counts.floor) {
    return buildMissing();
  }

  const page = toPage(
    mailbox.history.filter((one) => one.id > start),
    query,
    mostOnPage,
  );

  return Response.json({
    history: page.items.map((one) => {
      const mail = mailbox.messages.get(one.messageID);

      return {
        id: String(one.id),
        messagesAdded: [{ message: { id: one.messageID, threadId: mail?.threadID } }],
      };
    }),
    historyId: String(mailbox.counts.history),
    ...page.next,
  });
}

function buildMissing(): Response {
  return buildFailure(404, 'notFound');
}

function buildFailure(status: number, reason: string): Response {
  return Response.json({ error: { code: status, errors: [{ reason }] } }, { status });
}

interface Page<T> {
  readonly items: readonly T[];
  readonly next: { readonly nextPageToken?: string };
}

function toPage<T>(found: readonly T[], query: URLSearchParams, mostOnPage: number): Page<T> {
  const limit = Math.min(Number(query.get('maxResults') ?? 100), mostOnPage);
  const start = Number(query.get('pageToken') ?? 0);
  const end = start + limit;

  return {
    items: found.slice(start, end),
    next: end < found.length ? { nextPageToken: String(end) } : {},
  };
}

const labelSchema = z.object({ name: z.string() });

function writeLabel(mailbox: Mailbox, request: StandInRequest): Response {
  const name = labelSchema.parse(JSON.parse(request.body)).name;

  if (mailbox.labels.has(name)) {
    return buildFailure(409, 'duplicate');
  }

  const id = `Label_${String(mailbox.labels.size + 1)}`;

  mailbox.labels.set(name, id);

  return Response.json({ id, name });
}

function isListed(mail: StoredMail, query: URLSearchParams): boolean {
  const isHidden = mail.labels.some((label) => label === 'SPAM' || label === 'TRASH');

  return (
    (query.get('includeSpamTrash') === 'true' || !isHidden) &&
    query.getAll('labelIds').every((label) => mail.labels.includes(label)) &&
    (query.get('q') ?? '')
      .split(/\s+/u)
      .filter((word) => word !== '')
      .every((word) => isFound(mail, word))
  );
}

const LABEL_NAMES = new Map([
  ['sent', 'SENT'],
  ['drafts', 'DRAFT'],
]);

function isFound(mail: StoredMail, word: string): boolean {
  const headers = parseStoredMail(mail.raw).headers;

  const pick = (name: string): string =>
    headers.find(([key]) => key.toLowerCase() === name)?.[1] ?? '';

  const [key = '', ...rest] = word.split(':');
  const value = rest.join(':').toLowerCase();

  return match(key)
    .with('from', () => pick('from').toLowerCase().includes(value))
    .with('after', () => mail.atMs >= Number(value) * 1000)
    .with('rfc822msgid', () => pick('message-id').toLowerCase() === `<${value}>`)
    .with('-in', () => !mail.labels.includes(LABEL_NAMES.get(value) ?? ''))
    .otherwise(() => pick('subject').toLowerCase().includes(word.toLowerCase()));
}

function writeSent(mailbox: Mailbox, raw: Uint8Array, threadID: string | undefined): StoredMail {
  const id = mailbox.deliver({
    labels: ['SENT'],
    ...(threadID === undefined ? {} : { threadID }),
  });

  const mail = mailbox.messages.get(id);

  if (mail === undefined) {
    throw new Error('the mailbox holds what it just took');
  }

  // Gmail takes the hidden copies out of what it sends, and keeps them in your own copy.
  const sent = { ...mail, raw };

  mailbox.messages.set(id, sent);

  return sent;
}

function toMessage(mail: StoredMail, query: URLSearchParams): object {
  const format = query.get('format') ?? 'full';
  const stored = parseStoredMail(mail.raw);
  const words = collectParts(stored.root).find((part) => part.mimeType === 'text/plain');

  const named = new Set(query.getAll('metadataHeaders').map((name) => name.toLowerCase()));

  const headers = stored.headers
    .filter(([name]) => format === 'full' || named.size === 0 || named.has(name.toLowerCase()))
    .map(([name, value]) => ({ name, value }));

  return {
    id: mail.id,
    threadId: mail.threadID,
    labelIds: mail.labels,
    snippet: Buffer.from(words?.bytes ?? [])
      .toString('utf8')
      .slice(0, 80),
    internalDate: String(mail.atMs),
    ...(format === 'raw' ? { raw: Buffer.from(mail.raw).toString('base64url') } : {}),
    ...(format === 'metadata' ? { payload: { mimeType: stored.root.mimeType, headers } } : {}),
    ...(format === 'full' ? { payload: { ...toPayload(stored.root), headers } } : {}),
  };
}

function collectParts(part: StoredPart): readonly StoredPart[] {
  return [part, ...part.parts.flatMap((child) => collectParts(child))];
}

function toPayload(part: StoredPart): object {
  return {
    partId: part.partID,
    mimeType: part.mimeType,
    filename: part.filename,
    headers: part.headers.map(([name, value]) => ({ name, value })),
    body:
      part.filename === ''
        ? {
            size: part.bytes.byteLength,
            data: Buffer.from(part.bytes).toString('base64url'),
          }
        : { size: part.bytes.byteLength, attachmentId: `att-${part.partID}` },
    parts: part.parts.map((child) => toPayload(child)),
  };
}

function listThread(mailbox: Mailbox, threadID: string): readonly StoredMail[] {
  return [...mailbox.messages.values()].filter((mail) => mail.threadID === threadID);
}

function toDraftRef(id: string, mail: StoredMail): object {
  return { id, message: { id: mail.id, threadId: mail.threadID } };
}
