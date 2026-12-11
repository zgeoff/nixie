import type { z } from 'zod';
import { jmapCapabilities } from './jmap-capabilities';
import { JMAPError, toErrorType } from './jmap-error';
import { jmapSchemas } from './jmap-schemas';

export interface JMAPClientOptions {
  // adds the token on the host, so the adapter holds none; a failure it throws names no token
  readonly fetch: (input: string, init?: RequestInit) => Promise<Response>;
  readonly sessionURL: string;
}

export interface JMAPClient {
  // runs one method and returns its arguments, or throws the JMAPError of its failure
  readonly call: <Schema extends z.ZodType>(
    method: string,
    args: Record<string, unknown>,
    schema: Schema,
  ) => Promise<z.output<Schema>>;
  readonly readBlob: (blobID: string) => Promise<Uint8Array>;
  readonly writeBlob: (raw: Uint8Array) => Promise<string>;
}

type Session = z.output<typeof jmapSchemas.session>;

interface OpenSession {
  readonly pending: Promise<Session>;
  readonly session: Session;
  readonly accountID: string;
}

const callID = 'c0';
const unreadableReply = 'Fastmail answered with a reply the adapter cannot read';

export function buildJMAPClient(options: JMAPClientOptions): JMAPClient {
  let cachedSession: Promise<Session> | null = null;

  const readSession = (): Promise<Session> => {
    cachedSession ??= requestSession(options);

    return cachedSession;
  };

  // A late failure on an old session must never drop the session that replaced it.
  const dropSession = (pending: Promise<Session>): void => {
    if (cachedSession === pending) {
      cachedSession = null;
    }
  };

  // A failed session read is not kept, so the next call asks again.
  const readOpenSession = async (): Promise<OpenSession> => {
    const pending = readSession();

    try {
      const session = await pending;

      const accountID = session.primaryAccounts[jmapCapabilities.mail];

      if (accountID === undefined) {
        throw new JMAPError('Fastmail names no mail account for the token');
      }

      return { pending, session, accountID };
    } catch (error) {
      dropSession(pending);
      throw error;
    }
  };

  // A failed request to a URL that the session named drops the session, so the next call reads it
  // again and picks up a session that Fastmail has since corrected.
  const sendOnSession = async (
    open: OpenSession,
    url: string,
    init: RequestInit,
  ): Promise<Response> => {
    try {
      return await send(options, url, init);
    } catch (error) {
      dropSession(open.pending);
      throw error;
    }
  };

  return {
    call: async (method, args, schema) => {
      const open = await readOpenSession();

      const response = await sendOnSession(open, open.session.apiUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          using: [jmapCapabilities.core, jmapCapabilities.mail, jmapCapabilities.submission],
          methodCalls: [[method, { accountId: open.accountID, ...args }, callID]],
        }),
      });

      const json = await readJSON(response);

      const body = jmapSchemas.methodResponses.safeParse(json);
      const first = body.success ? body.data.methodResponses[0] : undefined;

      if (!body.success || first === undefined || first[2] !== callID) {
        throw new JMAPError(unreadableReply);
      }

      // The session changed on the server, so the next call reads it again.
      if (body.data.sessionState !== open.session.state) {
        cachedSession = null;
      }

      if (first[0] === 'error') {
        const type = pickErrorType(first[1]);

        throw new JMAPError(`Fastmail refused ${method}: ${type}`, { type });
      }

      const parsed = schema.safeParse(first[1]);

      if (first[0] !== method || !parsed.success) {
        throw new JMAPError(unreadableReply);
      }

      return parsed.data;
    },
    readBlob: async (blobID) => {
      const open = await readOpenSession();

      const url = open.session.downloadUrl
        .replace('{accountId}', encodeURIComponent(open.accountID))
        .replace('{blobId}', encodeURIComponent(blobID))
        .replace('{name}', 'message.eml')
        .replace('{type}', encodeURIComponent('message/rfc822'));

      const response = await sendOnSession(open, url, { method: 'GET' });
      const bytes = await response.arrayBuffer();

      return new Uint8Array(bytes);
    },
    writeBlob: async (raw) => {
      const open = await readOpenSession();

      const url = open.session.uploadUrl.replace('{accountId}', encodeURIComponent(open.accountID));

      const response = await sendOnSession(open, url, {
        method: 'POST',
        headers: { 'content-type': 'message/rfc822' },
        body: raw,
      });

      const json = await readJSON(response);

      const uploaded = jmapSchemas.upload.safeParse(json);

      if (!uploaded.success) {
        throw new JMAPError(unreadableReply);
      }

      return uploaded.data.blobId;
    },
  };
}

async function requestSession(options: JMAPClientOptions): Promise<Session> {
  const response = await send(options, options.sessionURL, { method: 'GET' });
  const json = await readJSON(response);

  const session = jmapSchemas.session.safeParse(json);

  if (!session.success) {
    throw new JMAPError('Fastmail answered with a session the adapter cannot read');
  }

  return session.data;
}

const requestTimeoutMs = 30_000;

// Sends one request and returns the answer when its status is a success. A failure carries the
// status alone, never the answer's text.
async function send(options: JMAPClientOptions, url: string, init: RequestInit): Promise<Response> {
  let response: Response;

  try {
    response = await options.fetch(url, { ...init, signal: AbortSignal.timeout(requestTimeoutMs) });
  } catch (error) {
    throw new JMAPError(`Fastmail could not be reached: ${describeFetchFailure(error)}`);
  }

  if (response.ok) {
    return response;
  }

  const status = response.status;

  if (status === 401 || status === 403) {
    throw new JMAPError(`Fastmail refused the token (status ${String(status)})`);
  }

  throw new JMAPError(`Fastmail answered with status ${String(status)}`, {
    afterMs: readRetryAfterMs(response.headers),
  });
}

// The fetch's own failure. A refusal is nixie's text, which names the refused origin; any other
// error shows only its name, because its message can quote a URL from the session.
function describeFetchFailure(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'the fetch failed';
  }

  if (error.name === 'CredentialRefusalError') {
    return `${error.name}: ${error.message}`;
  }

  return error.name;
}

function readRetryAfterMs(headers: Headers): number | null {
  const value = headers.get('retry-after');

  if (value === null) {
    return null;
  }

  const seconds = Number(value);

  if (Number.isFinite(seconds) && seconds >= 0) {
    return seconds * 1000;
  }

  const dateMs = Date.parse(value);

  return Number.isNaN(dateMs) ? null : Math.max(0, dateMs - Date.now());
}

async function readJSON(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function pickErrorType(errorArguments: unknown): string {
  const parsed = jmapSchemas.errorArguments.safeParse(errorArguments);

  return parsed.success ? toErrorType(parsed.data.type) : 'unknown';
}
