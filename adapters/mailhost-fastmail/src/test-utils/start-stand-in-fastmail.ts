import { z } from 'zod';

type Place = 'inbox' | 'junk' | 'drafts' | 'sent';

interface HeldMail {
  readonly id: string;
  readonly raw: string;
  readonly receivedAtMs: number;
  readonly createdState: number;

  // The state of its last change.
  changedState: number;
  place: Place;
}

interface DeliveredMail {
  // now when left out
  readonly receivedAtMs?: number;
  readonly place?: Place;
}

interface Refusal {
  readonly status: number;
  readonly retryAfter?: string;
}

export interface StandInFastmail {
  readonly origin: string;

  // The token that it takes, and the address of its mailbox. Each is invented.
  readonly token: string;
  readonly address: string;

  // Every mail that it holds, and the ID of each that it took for delivery, once for each time.
  readonly mails: HeldMail[];
  readonly submissions: string[];

  // Each request that came with the right token, such as GET session or Email/changes.
  readonly requests: string[];

  // Puts a mail in a mailbox, the inbox when left out.
  readonly deliver: (raw: string, given?: DeliveredMail) => HeldMail;
  readonly move: (mail: HeldMail, place: Place) => void;
  readonly remove: (mail: HeldMail) => void;

  // Forgets every change so far, so that a client has to scan the inbox again.
  readonly forgetChanges: () => void;

  readonly behaviour: {
    // How it answers a mail to deliver: it takes it, takes it or loses it and says nothing, or takes it
    // and doesn't file it as sent.
    sends: 'taken' | 'taken-in-silence' | 'lost-in-silence' | 'taken-unfiled';

    // What the next requests get in place of an answer, in order.
    readonly refusals: Refusal[];

    // The error that a method answers with, by the method's name.
    readonly methodErrors: Map<string, string>;

    // The most IDs in an answer, whatever the client asks for.
    pageLimit: number;

    // The origins that the session names for the API and for downloads.
    readonly names: { api: string; download: string };

    // The other addresses that share the inbox.
    readonly otherAddresses: string[];
  };
  readonly stop: () => Promise<void>;
}

const TOKEN = 'pearTreeOrchardGateLanternQuartz';
const ADDRESS = 'nixie@mail.example';
const ACCOUNT_ID = 'u-1';
const IDENTITY_ID = 'identity-1';
const argsSchema = z.record(z.string(), z.unknown());
const methodCall = z.tuple([z.string(), argsSchema, z.string()]);
const callsSchema = z.object({ methodCalls: z.tuple([methodCall]) });
const changesSchema = z.object({ sinceState: z.string(), maxChanges: z.int() });
const headerFilter = z.tuple([z.literal('Message-ID'), z.string()]);

const querySchema = z.object({
  filter: z.object({ inMailbox: z.string(), header: headerFilter.optional() }),
  position: z.int().default(0),
  anchor: z.string().optional(),
  anchorOffset: z.int().default(0),
  limit: z.int(),
});

const draftSchema = z.object({
  blobId: z.string(),
  mailboxIds: z.strictObject({ drafts: z.literal(true) }),
  keywords: z.strictObject({ $draft: z.literal(true) }),
});

const importSchema = z.object({ emails: z.object({ draft: draftSchema }) });
const submission = z.object({ identityId: z.string(), emailId: z.string() });

const filing = z.strictObject({
  'mailboxIds/drafts': z.null(),
  'mailboxIds/sent': z.literal(true),
  'keywords/$draft': z.null(),
});

const submitSchema = z.object({
  create: z.object({ submission }),
  onSuccessUpdateEmail: z.object({ '#submission': filing }),
});

const idsSchema = z.object({ ids: z.array(z.string()) });
const submittedFilter = z.object({ emailIds: z.array(z.string()) });
const submittedSchema = z.object({ filter: submittedFilter });

// Null for a method that the stand-in answers with silence.
type Answer = Record<string, unknown> | string | null;

interface StandInOptions {
  readonly nowMs?: () => number;
}

// Fastmail's JMAP API on loopback, as RFC 8620, RFC 8621 and Fastmail's own page say it answers: a
// session behind a bearer token, times in whole seconds, no second mail with the same Message-ID, and a
// submission that files the mail once it is taken.
export function startStandInFastmail(options: StandInOptions = {}): StandInFastmail {
  const nowMs = options.nowMs ?? Date.now;
  const mails: HeldMail[] = [];
  const submissions: string[] = [];
  const requests: string[] = [];

  const uploads = new Map<string, string>();

  const life = { state: 0, forgottenBefore: 0, count: 0 };

  const behaviour: StandInFastmail['behaviour'] = {
    sends: 'taken',
    refusals: [],
    methodErrors: new Map(),
    pageLimit: 500,
    names: { api: '', download: '' },
    otherAddresses: [],
  };

  const deliver: StandInFastmail['deliver'] = (raw, given = {}) => {
    life.state += 1;
    life.count += 1;

    const mail: HeldMail = {
      id: `M${String(life.count)}`,
      raw,
      receivedAtMs: Math.floor((given.receivedAtMs ?? nowMs()) / 1000) * 1000,
      createdState: life.state,
      changedState: life.state,
      place: given.place ?? 'inbox',
    };

    mails.push(mail);

    return mail;
  };

  const move = (mail: HeldMail, place: Place) => {
    life.state += 1;
    mail.changedState = life.state;
    mail.place = place;
  };

  const answerChanges = (args: Record<string, unknown>): Answer => {
    const asked = changesSchema.parse(args);
    const since = Number(asked.sinceState);

    if (since < life.forgottenBefore) {
      return 'cannotCalculateChanges';
    }

    const changed = mails
      .filter((mail) => mail.changedState > since)
      .toSorted((left, right) => left.changedState - right.changedState);

    const page = changed.slice(0, Math.min(asked.maxChanges, behaviour.pageLimit));
    const hasMoreChanges = page.length < changed.length;
    const newState = hasMoreChanges ? (page.at(-1)?.changedState ?? since) : life.state;

    return {
      oldState: asked.sinceState,
      newState: String(newState),
      hasMoreChanges,
      created: page.filter((mail) => mail.createdState > since).map((mail) => mail.id),
      updated: page.filter((mail) => mail.createdState <= since).map((mail) => mail.id),
      destroyed: [],
    };
  };

  const answerQuery = (args: Record<string, unknown>): Answer => {
    const asked = querySchema.parse(args);

    // A search index drops the brackets, so a longer ID that holds the text is a hit too.
    const wanted = asked.filter.header?.[1].replaceAll(/[<>]/gu, '') ?? '';

    const found = mails
      .filter((mail) => mail.place === asked.filter.inMailbox)
      .filter((mail) => (pickHeader(mail, 'Message-ID') ?? '').includes(wanted))
      .toSorted((left, right) => left.receivedAtMs - right.receivedAtMs);

    const anchor = found.findIndex((mail) => mail.id === asked.anchor);

    if (asked.anchor !== undefined && anchor === -1) {
      return 'anchorNotFound';
    }

    const start = asked.anchor === undefined ? asked.position : anchor + asked.anchorOffset;
    const page = found.slice(start, start + Math.min(asked.limit, behaviour.pageLimit));

    return { ids: page.map((mail) => mail.id), position: start };
  };

  const answerImport = (args: Record<string, unknown>): Answer => {
    const asked = importSchema.parse(args);
    const raw = uploads.get(asked.emails.draft.blobId);

    if (raw === undefined) {
      return { notCreated: { draft: { type: 'invalidProperties' } } };
    }

    const messageID = pickHeaderOf(raw, 'Message-ID');
    const held = mails.find((mail) => pickHeader(mail, 'Message-ID') === messageID);

    if (held !== undefined) {
      return { notCreated: { draft: { type: 'alreadyExists', existingId: held.id } } };
    }

    const draft = deliver(raw, { place: 'drafts' });

    return { created: { draft: { id: draft.id } } };
  };

  const answerSubmission = (args: Record<string, unknown>): Answer => {
    const asked = submitSchema.parse(args);
    const wanted = asked.create.submission;
    const mail = mails.find((one) => one.id === wanted.emailId);

    if (mail === undefined || wanted.identityId !== IDENTITY_ID) {
      return { notCreated: { submission: { type: 'invalidProperties' } } };
    }

    if (behaviour.sends === 'lost-in-silence') {
      return null;
    }

    submissions.push(mail.id);

    if (behaviour.sends !== 'taken-unfiled') {
      move(mail, 'sent');
    }

    return behaviour.sends === 'taken-in-silence'
      ? null
      : { created: { submission: { id: `S${String(submissions.length)}` } } };
  };

  const answerGet = (args: Record<string, unknown>): Answer => {
    const asked = idsSchema.parse(args);

    return {
      state: String(life.state),
      list: mails.filter((mail) => asked.ids.includes(mail.id)).map((mail) => toWire(mail)),
      notFound: asked.ids.filter((id) => !mails.some((mail) => mail.id === id)),
    };
  };

  const answerSubmissions = (args: Record<string, unknown>): Answer => {
    const asked = submittedSchema.parse(args);

    return { ids: submissions.filter((id) => asked.filter.emailIds.includes(id)) };
  };

  const methods: Readonly<Record<string, (args: Record<string, unknown>) => Answer>> = {
    'Mailbox/get': () => ({
      list: ['inbox', 'junk', 'drafts', 'sent'].map((role) => ({ id: role, role })),
    }),
    'Identity/get': () => ({
      list: [
        { id: IDENTITY_ID, email: ADDRESS },
        ...behaviour.otherAddresses.map((email) => ({ id: email, email })),
      ],
    }),
    'Email/get': answerGet,
    'Email/changes': answerChanges,
    'Email/query': answerQuery,
    'Email/import': answerImport,
    'EmailSubmission/query': answerSubmissions,
    'EmailSubmission/set': answerSubmission,
  };

  const answerCall = async (request: Request): Promise<Response> => {
    const json: unknown = await request.json();

    const [[method, args, callID]] = callsSchema.parse(json).methodCalls;

    requests.push(method);

    const answer = behaviour.methodErrors.get(method) ?? methods[method]?.(args) ?? null;

    if (answer === null) {
      await waitForAbort(request.signal);
    }

    const response =
      typeof answer === 'string' ? ['error', { type: answer }, callID] : [method, answer, callID];

    return Response.json({ methodResponses: [response], sessionState: 'session-1' });
  };

  const answerRequest = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);

    if (request.headers.get('authorization') !== `Bearer ${TOKEN}`) {
      // It writes what it was given into its answer, which must reach no log.
      return new Response(`refused ${request.headers.get('authorization') ?? ''}`, { status: 401 });
    }

    const refusal = behaviour.refusals.shift();

    if (refusal !== undefined) {
      return new Response('refused', {
        status: refusal.status,
        headers: refusal.retryAfter === undefined ? {} : { 'retry-after': refusal.retryAfter },
      });
    }

    if (url.pathname === '/jmap/session') {
      requests.push('GET session');

      return Response.json({
        apiUrl: `${behaviour.names.api}/jmap/api/`,
        downloadUrl: `${behaviour.names.download}/jmap/download/{accountId}/{blobId}/{name}?type={type}`,
        uploadUrl: `${behaviour.names.api}/jmap/upload/{accountId}/`,
        primaryAccounts: { 'urn:ietf:params:jmap:mail': ACCOUNT_ID },
        state: 'session-1',
      });
    }

    if (url.pathname === '/jmap/api/') {
      return answerCall(request);
    }

    if (url.pathname === `/jmap/upload/${ACCOUNT_ID}/`) {
      const raw = await request.text();

      const blobId = `B${String(uploads.size + 1)}`;

      requests.push('POST upload');
      uploads.set(blobId, raw);

      return Response.json({ accountId: ACCOUNT_ID, blobId, type: 'message/rfc822' });
    }

    const blobID = /^\/jmap\/download\/u-1\/blob-(?<id>[^/]+)\/message\.eml$/u.exec(url.pathname);
    const mail = mails.find((one) => one.id === blobID?.groups?.['id']);

    requests.push('GET download');

    return mail === undefined ? new Response('', { status: 404 }) : new Response(mail.raw);
  };

  const site = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    maxRequestBodySize: 64 * 1024 * 1024,
    fetch: answerRequest,
  });

  const origin = `http://127.0.0.1:${String(site.port)}`;

  behaviour.names.api = origin;
  behaviour.names.download = origin;

  return {
    origin,
    token: TOKEN,
    address: ADDRESS,
    mails,
    submissions,
    requests,
    deliver,
    move,
    remove: (mail) => {
      life.state += 1;

      mails.splice(mails.indexOf(mail), 1);
    },
    forgetChanges: () => {
      life.state += 1;
      life.forgottenBefore = life.state;
    },
    behaviour,
    stop: () => site.stop(true),
  };
}

function pickHeader(mail: HeldMail, name: string): string | null {
  return pickHeaderOf(mail.raw, name);
}

function pickHeaderOf(raw: string, name: string): string | null {
  const [head = ''] = raw.split('\r\n\r\n');
  const prefix = `${name.toLowerCase()}:`;
  const line = head.split('\r\n').find((one) => one.toLowerCase().startsWith(prefix));

  return line === undefined ? null : line.slice(prefix.length).trim();
}

function toWire(mail: HeldMail) {
  return {
    id: mail.id,
    blobId: `blob-${mail.id}`,

    // UTC, in whole seconds.
    receivedAt: new Date(mail.receivedAtMs).toISOString().replace('.000Z', 'Z'),
    size: new TextEncoder().encode(mail.raw).byteLength,
    mailboxIds: { [mail.place]: true },
    to: collectAddresses(mail, 'To'),
    cc: collectAddresses(mail, 'Cc'),
    from: collectAddresses(mail, 'From'),
    subject: pickHeader(mail, 'Subject'),
    messageId: [...(pickHeader(mail, 'Message-ID') ?? '').matchAll(/<(?<id>[^<>]+)>/gu)].map(
      (match) => match.groups?.['id'] ?? '',
    ),
    'header:X-Delivered-To:asText:all': [pickHeader(mail, 'X-Delivered-To') ?? []].flat(),
  };
}

function collectAddresses(mail: HeldMail, name: string) {
  return [...(pickHeader(mail, name) ?? '').matchAll(/[^\s<>,]+@[^\s<>,]+/gu)].map((match) => ({
    email: match[0],
  }));
}

function waitForAbort(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    signal.addEventListener(
      'abort',
      () => {
        resolve();
      },
      { once: true },
    );
  });
}
