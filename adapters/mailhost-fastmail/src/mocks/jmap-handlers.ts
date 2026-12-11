import { HttpResponse, http } from 'msw';
import { z } from 'zod';
import { jmapAPIURL, jmapDownloadURL, jmapSessionURL, jmapUploadURL } from './jmap-api-url';
import { jmapStore } from './jmap-store';

const accountID = 'acct-1';
const methodCall = z.tuple([z.string(), z.record(z.string(), z.unknown()), z.string()]);
const methodCallsSchema = z.object({ methodCalls: z.array(methodCall) });

export const jmapHandlers = [
  http.get(jmapSessionURL, (info) => {
    const refusal = readRefusal(info.request);

    if (refusal !== null) {
      return refusal;
    }

    return HttpResponse.json({
      state: jmapStore.hooks.sessionState,
      apiUrl: jmapStore.hooks.sessionAPIURL ?? jmapAPIURL,
      downloadUrl: jmapStore.hooks.sessionDownloadURL ?? jmapDownloadURL,
      uploadUrl: jmapStore.hooks.sessionUploadURL ?? jmapUploadURL,
      primaryAccounts: { 'urn:ietf:params:jmap:mail': accountID },
    });
  }),
  http.post(jmapAPIURL, async (info) => {
    const refusal = readRefusal(info.request);

    if (refusal !== null) {
      return refusal;
    }

    // The root preload runs the web client's MSW server beside this one, and the request reaches
    // both, so a read of the body itself fails with ERR_BODY_ALREADY_USED.
    const json: unknown = await info.request.clone().json();

    const body = methodCallsSchema.parse(json);
    const [method, args, callID] = body.methodCalls[0] ?? ['', {}, ''];

    const answer =
      jmapStore.hooks.methodErrors.get(method) ??
      jmapStore.hooks.rawAnswers.get(method) ??
      answerMethod(method, args);

    const mismatch = jmapStore.hooks.mismatch;

    jmapStore.hooks.mismatch = null;

    const answeredMethod = mismatch?.method ?? method;
    const answeredCallID = mismatch?.callID ?? callID;

    return HttpResponse.json({
      methodResponses: [
        typeof answer === 'string'
          ? ['error', { type: answer }, answeredCallID]
          : [answeredMethod, answer, answeredCallID],
      ],
      sessionState: jmapStore.hooks.sessionState,
    });
  }),
  http.get('https://ams-www.fastmailusercontent.com/jmap/download/:account/:blob/:name', (info) => {
    const refusal = readRefusal(info.request);

    if (refusal !== null) {
      return refusal;
    }

    const blobID = String(info.params['blob']);
    const bytes = jmapStore.readBlob(blobID);

    return bytes === undefined
      ? new HttpResponse(null, { status: 404 })
      : new HttpResponse(bytes, { headers: { 'content-type': 'message/rfc822' } });
  }),
  http.post('https://ams.api.fastmail.com/jmap/upload/:account/', async (info) => {
    const refusal = readRefusal(info.request);

    if (refusal !== null) {
      return refusal;
    }

    const buffer = await info.request.clone().arrayBuffer();

    const bytes = new Uint8Array(buffer);

    const blobId = jmapStore.writeBlob(bytes);

    return HttpResponse.json({ accountId: accountID, blobId, type: 'message/rfc822' });
  }),
];

// Answers 401 for a token the mock does not accept, and the next planned failure, and keeps the
// request.
function readRefusal(request: Request): Response | null {
  const authorization = request.headers.get('authorization') ?? '';

  jmapStore.hooks.requests.push({
    path: new URL(request.url).pathname,
    method: request.method,
    authorization,
  });

  const failure = jmapStore.hooks.failFirst.shift();

  if (failure !== undefined) {
    return new HttpResponse(echo(authorization), {
      status: failure.status,
      headers:
        failure.retryAfterSeconds === undefined
          ? {}
          : { 'retry-after': String(failure.retryAfterSeconds) },
    });
  }

  if (authorization !== `Bearer ${jmapStore.readToken()}`) {
    return new HttpResponse(echo(authorization), { status: 401 });
  }

  return null;
}

function echo(authorization: string): string {
  return jmapStore.hooks.isEchoingToken ? `rejected ${authorization}` : 'rejected';
}

// The arguments of the method's answer, or the type of the error that it answers with.
function answerMethod(
  method: string,
  args: Record<string, unknown>,
): Record<string, unknown> | string {
  const emails = jmapStore.readEmails();
  const state = jmapStore.readState();

  if (method === 'Mailbox/get') {
    return {
      accountId: accountID,
      state: 'm1',
      list: Object.entries(jmapStore.mailboxIDs).map(([role, id]) => ({ id, role })),
    };
  }

  if (method === 'Identity/get') {
    return { accountId: accountID, state: 'i1', list: jmapStore.hooks.identities };
  }

  if (method === 'Email/get') {
    const ids = z.array(z.string()).parse(args['ids']);

    return {
      accountId: accountID,
      state,
      list: emails.filter((email) => ids.includes(email.id)).map((email) => toJMAPEmail(email)),
    };
  }

  if (method === 'Email/changes') {
    return answerChanges(args);
  }

  if (method === 'Email/query') {
    return answerQuery(args);
  }

  if (method === 'Email/import') {
    return answerImport(args);
  }

  if (method === 'EmailSubmission/query') {
    const filter = z.object({ emailIds: z.array(z.string()) }).parse(args['filter']);

    return {
      accountId: accountID,
      ids: jmapStore.readSubmissions().filter((emailID) => filter.emailIds.includes(emailID)),
    };
  }

  if (method === 'EmailSubmission/set') {
    return answerSubmission(args);
  }

  if (method === 'Email/set') {
    return answerEmailSet(args);
  }

  return 'unknownMethod';
}

type MockEmail = ReturnType<typeof jmapStore.readEmails>[number];

function toJMAPEmail(email: MockEmail): Record<string, unknown> {
  const from = collectAddresses(email, 'From');

  return {
    id: email.id,
    blobId: email.blobId,
    receivedAt: email.receivedAt,
    size: email.raw.length,
    mailboxIds: { [jmapStore.mailboxIDs[email.mailbox]]: true },
    to: collectAddresses(email, 'To'),
    cc: collectAddresses(email, 'Cc'),
    from,
    subject: findHeader(email, 'Subject'),
    messageId: collectMessageIDs(email),
    'header:X-Delivered-To:asText:all': collectHeaders(email, 'X-Delivered-To'),
  };
}

function collectAddresses(email: MockEmail, name: string): { email: string }[] {
  const value = findHeader(email, name) ?? '';

  return [...value.matchAll(/[^\s<>,]+@[^\s<>,]+/gu)].map((match) => ({ email: match[0] }));
}

// The value of a header of the raw message, or null.
function findHeader(email: MockEmail, name: string): string | null {
  const head = new TextDecoder().decode(email.raw).split('\r\n\r\n')[0] ?? '';
  const prefix = `${name.toLowerCase()}:`;
  const line = head.split('\r\n').find((entry) => entry.toLowerCase().startsWith(prefix));

  return line === undefined ? null : line.slice(prefix.length).trim();
}

function collectMessageIDs(email: MockEmail): string[] {
  const value = findHeader(email, 'Message-ID') ?? '';

  return [...value.matchAll(/<(?<id>[^<>]+)>/gu)].map((match) => match.groups?.['id'] ?? '');
}

function collectHeaders(email: MockEmail, name: string): string[] | null {
  const head = new TextDecoder().decode(email.raw).split('\r\n\r\n')[0] ?? '';
  const prefix = `${name.toLowerCase()}:`;

  const values = head
    .split('\r\n')
    .filter((entry) => entry.toLowerCase().startsWith(prefix))
    .map((entry) => entry.slice(prefix.length).trim());

  return values.length === 0 ? null : values;
}

function answerChanges(args: Record<string, unknown>): Record<string, unknown> | string {
  const since = Number(String(args['sinceState']).slice(1));

  if (Number.isNaN(since) || since < jmapStore.readForgottenBefore()) {
    return 'cannotCalculateChanges';
  }

  const maxChanges = Math.min(
    z.int().parse(args['maxChanges']),
    jmapStore.hooks.changesLimit ?? Infinity,
  );

  const changed = jmapStore
    .readEmails()
    .filter((email) => email.changedState > since)
    .toSorted((left, right) => left.changedState - right.changedState);

  const taken = changed.slice(0, maxChanges);
  const last = taken.at(-1);
  const hasMore = changed.length > taken.length;

  return {
    accountId: accountID,
    oldState: args['sinceState'],
    newState:
      hasMore && last !== undefined ? `s${String(last.changedState)}` : jmapStore.readState(),
    hasMoreChanges: hasMore,
    created: taken.filter((email) => email.createdState > since).map((email) => email.id),
    updated: taken.filter((email) => email.createdState <= since).map((email) => email.id),
    destroyed: [],
  };
}

function answerQuery(args: Record<string, unknown>): Record<string, unknown> | string {
  const filter = z
    .object({ inMailbox: z.string(), header: z.tuple([z.string(), z.string()]).optional() })
    .parse(args['filter']);

  const position = z.int().optional().parse(args['position']) ?? 0;
  const anchor = z.string().optional().parse(args['anchor']);
  const anchorOffset = z.int().optional().parse(args['anchorOffset']) ?? 0;
  const limit = Math.min(z.int().parse(args['limit']), jmapStore.hooks.queryLimit ?? Infinity);

  const matching = jmapStore
    .readEmails()
    .filter((email) => jmapStore.mailboxIDs[email.mailbox] === filter.inMailbox)
    .filter((email) => filter.header === undefined || isHeaderHit(email, filter.header))
    .toSorted((left, right) => left.receivedAt.localeCompare(right.receivedAt));

  const anchorIndex = matching.findIndex((email) => email.id === anchor);

  if (anchor !== undefined && anchorIndex === -1) {
    return 'anchorNotFound';
  }

  const start = anchor === undefined ? position : anchorIndex + anchorOffset;

  return {
    accountId: accountID,
    ids: matching.slice(start, start + limit).map((email) => email.id),
    total: matching.length,
  };
}

// The header filter matches a header whose value holds the text, brackets left out, as a search
// index does, so a message with a longer ID is a hit.
function isHeaderHit(email: MockEmail, header: [string, string]): boolean {
  const wanted = header[1].replaceAll(/[<>]/gu, '');

  return (findHeader(email, header[0]) ?? '').includes(wanted);
}

function answerImport(args: Record<string, unknown>): Record<string, unknown> {
  const flags = z.record(z.string(), z.boolean());
  const draftSchema = z.object({ blobId: z.string(), mailboxIds: flags, keywords: flags });
  const emails = z.object({ draft: draftSchema }).parse(args['emails']);
  const draft = emails.draft;
  const draftsOnly = JSON.stringify({ [jmapStore.mailboxIDs.drafts]: true });
  const draftKeywords = JSON.stringify({ $draft: true });

  const isDraft =
    JSON.stringify(draft.mailboxIds) === draftsOnly &&
    JSON.stringify(draft.keywords) === draftKeywords;

  if (!isDraft) {
    return { accountId: accountID, notCreated: { draft: { type: 'invalidProperties' } } };
  }

  const raw = jmapStore.readBlob(draft.blobId) ?? new Uint8Array();

  const text = new TextDecoder().decode(raw);

  const existing = jmapStore
    .readEmails()
    .find(
      (email) =>
        (email.mailbox === 'drafts' || email.mailbox === 'sent') &&
        new TextDecoder().decode(email.raw) === text,
    );

  if (existing !== undefined) {
    return {
      accountId: accountID,
      notCreated: { draft: { type: 'alreadyExists', existingId: existing.id } },
    };
  }

  const email = jmapStore.deliver(text, new Date().toISOString(), 'drafts');

  return { accountId: accountID, created: { draft: { id: email.id } } };
}

function answerSubmission(args: Record<string, unknown>): Record<string, unknown> {
  const create = z
    .object({ submission: z.object({ identityId: z.string(), emailId: z.string() }) })
    .parse(args['create']);

  const submission = create.submission;

  const draft = jmapStore
    .readEmails()
    .find((email) => email.id === submission.emailId && email.mailbox === 'drafts');

  if (draft === undefined || submission.identityId !== jmapStore.assistantIdentity.id) {
    return { notCreated: { submission: { type: 'invalidProperties' } } };
  }

  jmapStore.writeSubmission(draft.id);

  return { accountId: accountID, created: { submission: { id: 'submission-1' } } };
}

function answerEmailSet(args: Record<string, unknown>): Record<string, unknown> {
  const update = z.record(z.string(), z.record(z.string(), z.unknown())).parse(args['update']);
  const [emailID, patch] = Object.entries(update)[0] ?? ['', {}];
  const email = jmapStore.readEmails().find((entry) => entry.id === emailID);

  const filing = JSON.stringify({
    [`mailboxIds/${jmapStore.mailboxIDs.drafts}`]: null,
    [`mailboxIds/${jmapStore.mailboxIDs.sent}`]: true,
    'keywords/$draft': null,
  });

  const isFiling = JSON.stringify(patch) === filing;

  if (email === undefined || !isFiling) {
    return { accountId: accountID, notUpdated: { [emailID]: { type: 'invalidPatch' } } };
  }

  jmapStore.move(email, 'sent');

  return { accountId: accountID, updated: { [emailID]: null } };
}
