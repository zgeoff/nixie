import { HttpResponse, http } from 'msw';
import { z } from 'zod';
import { jmapAPIURL, jmapSessionURL } from './jmap-api-url';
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
      apiUrl: jmapAPIURL,
      downloadUrl: 'https://jmap.test/jmap/download/{accountId}/{blobId}/{name}?type={type}',
      uploadUrl: 'https://jmap.test/jmap/upload/{accountId}/',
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
    const answer = jmapStore.hooks.methodErrors.get(method) ?? answerMethod(method, args);

    return HttpResponse.json({
      methodResponses: [
        typeof answer === 'string' ? ['error', { type: answer }, callID] : [method, answer, callID],
      ],
      sessionState: 's',
    });
  }),
  http.get('https://jmap.test/jmap/download/:account/:blob/:name', (info) => {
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
  http.post('https://jmap.test/jmap/upload/:account/', async (info) => {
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
    return {
      accountId: accountID,
      state: 'i1',
      list: [{ id: 'identity-1', email: 'assistant@nixie.example.org' }],
    };
  }

  if (method === 'Email/get') {
    const ids = z.array(z.string()).parse(args['ids']);

    return {
      accountId: accountID,
      state,
      list: emails
        .filter((email) => ids.includes(email.id))
        .map((email) => ({
          id: email.id,
          blobId: email.blobId,
          receivedAt: email.receivedAt,
          mailboxIds: { [jmapStore.mailboxIDs[email.mailbox]]: true },
        })),
    };
  }

  if (method === 'Email/changes') {
    const since = Number(String(args['sinceState']).slice(1));

    if (Number.isNaN(since) || since < jmapStore.readForgottenBefore()) {
      return 'cannotCalculateChanges';
    }

    return {
      accountId: accountID,
      oldState: args['sinceState'],
      newState: state,
      hasMoreChanges: false,
      created: emails.filter((email) => email.createdState > since).map((email) => email.id),
      updated: [],
      destroyed: [],
    };
  }

  if (method === 'Email/query') {
    return answerQuery(args);
  }

  if (method === 'Email/import') {
    const raw = jmapStore.readBlob(readDraftBlobID(args));

    const email = jmapStore.deliver(
      new TextDecoder().decode(raw),
      new Date().toISOString(),
      'drafts',
    );

    return { accountId: accountID, created: { draft: { id: email.id } } };
  }

  if (method === 'EmailSubmission/set') {
    const sendable = emails.find((email) => email.mailbox === 'drafts');

    if (sendable === undefined) {
      return { notCreated: { submission: { type: 'invalidProperties' } } };
    }

    sendable.mailbox = 'sent';

    return { accountId: accountID, created: { submission: { id: 'submission-1' } } };
  }

  return 'unknownMethod';
}

function answerQuery(args: Record<string, unknown>): Record<string, unknown> {
  const filter = z
    .object({ inMailbox: z.string(), header: z.tuple([z.string(), z.string()]).optional() })
    .parse(args['filter']);

  const position = z.int().optional().parse(args['position']) ?? 0;
  const limit = z.int().parse(args['limit']);

  const matching = jmapStore
    .readEmails()
    .filter((email) => jmapStore.mailboxIDs[email.mailbox] === filter.inMailbox)
    .filter(
      (email) =>
        filter.header === undefined ||
        new TextDecoder().decode(email.raw).includes(`${filter.header[0]}: ${filter.header[1]}`),
    )
    .toSorted((left, right) => left.receivedAt.localeCompare(right.receivedAt));

  return {
    accountId: accountID,
    ids: matching.slice(position, position + limit).map((email) => email.id),
    total: matching.length,
  };
}

function readDraftBlobID(args: Record<string, unknown>): string {
  const emails = z.object({ draft: z.object({ blobId: z.string() }) }).parse(args['emails']);

  return emails.draft.blobId;
}
