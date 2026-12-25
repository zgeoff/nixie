import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { getRefusedStatus } from '../sessions/get-refused-status.ts';
import { toSessionCaller } from '../sessions/to-session-caller.ts';
import { waitForEnd } from '../sessions/wait-for-end.ts';
import { writeCheckFailure } from '../sessions/write-check-failure.ts';
import type {
  FilesPort,
  HTTPTransportOptions,
  OperationCapability,
  RequestSession,
  SignIn,
} from '../types.ts';
import { buildClosingBody } from './build-closing-body.ts';
import { pickServedType } from './pick-served-type.ts';

export const FILES_PATH = '/rpc/files/';

interface FileScope {
  readonly ports: HTTPTransportOptions;
  readonly web: FilesPort;
  readonly session: RequestSession;
  readonly capability: OperationCapability;
}

// Files in and out, each decided by an ordinary operation of the session's own capability, so the
// rules and the record hold here too. Only the bytes go round the action.
export function answerFile(
  ports: HTTPTransportOptions,
  signIn: SignIn,
  request: Request,
): Promise<Response> {
  const url = new URL(request.url);

  const fileID = url.pathname.slice(FILES_PATH.length);

  if (signIn.kind !== 'signed-in') {
    return Promise.resolve(new Response(null, { status: getRefusedStatus(signIn.kind) }));
  }

  if (signIn.session.lock !== 'open') {
    return Promise.resolve(new Response(null, { status: getRefusedStatus('locked') }));
  }

  const web = ports.files;

  if (web === null) {
    return Promise.resolve(new Response('not found', { status: 404 }));
  }

  const session = signIn.session;

  const scope: FileScope = {
    ports,
    web,
    session,
    capability: ports.openCapability(toSessionCaller(session)),
  };

  if (request.method === 'POST' && fileID === '') {
    return answerUpload(scope, request, url);
  }

  const download = request.method === 'GET' ? findDownload(ports, web, url) : null;

  if (download !== null) {
    return answerDownload(scope, download);
  }

  return Promise.resolve(new Response('not found', { status: 404 }));
}

const uploaded = z.object({ file: z.string() });

async function answerUpload(scope: FileScope, request: Request, url: URL): Promise<Response> {
  const length = Number(request.headers.get('content-length') ?? '');

  if (!Number.isSafeInteger(length) || length < 1) {
    return new Response('say how long the file is', { status: 411 });
  }

  // Refused on its type and length before a byte of it is read.
  const result = await scope.capability.actByName(scope.web.operations.upload, {
    mediaType: request.headers.get('content-type') ?? '',
    bytes: length,
  });

  if (result.kind !== 'done') {
    return answerNotDone(scope, result);
  }

  const file = uploaded.parse(result.value).file;

  const bytes = await request.bytes();

  // The bytes can take minutes to come, and one signed out or locked meanwhile stores nothing.
  const refused = await readRefusal(scope);

  if (refused !== null) {
    return refused;
  }

  // The name goes with the bytes and never in the action, which the log keeps.
  const written = await scope.web.writeUpload(file, {
    name: url.searchParams.get('name') ?? '',
    bytes,
  });

  return written.kind === 'stored'
    ? Response.json({ file })
    : Response.json(written, { status: 422 });
}

async function answerNotDone(
  scope: FileScope,
  result: Awaited<ReturnType<OperationCapability['actByName']>>,
): Promise<Response> {
  // A session that ended or was locked first is denied, and its page has to hear which.
  const refused = result.kind === 'denied' ? await readRefusal(scope) : null;

  return refused ?? Response.json(result, { status: 403 });
}

// The answer to a session that has ended or was locked since its request came in, or that nobody can
// check, or null for one that is still open.
async function readRefusal(scope: FileScope): Promise<Response | null> {
  const checked = await scope.ports.signedIn.sessions.check(scope.session.token, { for: 'open' });

  if (checked.kind === 'live') {
    return checked.lock === 'open'
      ? null
      : new Response(null, { status: getRefusedStatus('locked') });
  }

  if (checked.kind === 'failed') {
    writeCheckFailure(scope.ports.log, checked);
  }

  const kind = checked.kind === 'refused' ? 'signed-out' : checked.kind;

  return new Response(null, { status: getRefusedStatus(kind) });
}

// What a GET asks for: the operation that decides on it, and where its bytes are once that is done.
interface Download {
  readonly operation: string;
  readonly input: JsonObject;
  readonly readBytes: () => ReturnType<FilesPort['readOpened'] | FilesPort['readThumbnail']>;
}

// A file by its ID, or one of a feature's own downloads by the download's name and its ID.
function findDownload(ports: HTTPTransportOptions, web: FilesPort, url: URL): Download | null {
  const [name = '', id] = url.pathname.slice(FILES_PATH.length).split('/');

  if (id !== undefined) {
    const downloads = ports.downloads ?? {};
    const own = Object.hasOwn(downloads, name) ? downloads[name] : undefined;

    return own === undefined || id === ''
      ? null
      : { operation: own.operation, input: own.toInput(id), readBytes: () => own.readOpened(id) };
  }

  const isThumbnail = url.searchParams.get('size') === 'thumbnail';

  return name === ''
    ? null
    : {
        operation: web.operations.open,
        input: { file: name },
        readBytes: () => (isThumbnail ? web.readThumbnail(name) : web.readOpened(name)),
      };
}

async function answerDownload(scope: FileScope, download: Download): Promise<Response> {
  const wait = new AbortController();
  const closing = new AbortController();

  const endWait = () => {
    wait.abort();
  };

  // Before the action and the check, so an end or a lock that commits at any moment is heard.
  void waitForEnd(
    scope.ports,
    {
      sessionID: scope.session.sessionID,
      until: 'locked',
      onEnd: () => {
        closing.abort();
      },
    },
    wait.signal,
  );

  let response: Response | null = null;

  try {
    response = await readDownload(scope, download, { signal: closing.signal, endWait });

    return response;
  } finally {
    // The body of an answer with the file ends the wait itself, once its last byte has gone.
    if (response?.ok !== true) {
      endWait();
    }
  }
}

interface Closing {
  readonly signal: AbortSignal;
  readonly endWait: () => void;
}

async function readDownload(
  scope: FileScope,
  download: Download,
  closing: Closing,
): Promise<Response> {
  const result = await scope.capability.actByName(download.operation, download.input);

  if (result.kind !== 'done') {
    return answerNotDone(scope, result);
  }

  const read = await download.readBytes();

  if (read.kind !== 'read') {
    return new Response('not found', { status: 404 });
  }

  const refused = await readRefusal(scope);

  if (refused !== null) {
    return refused;
  }

  // The lock itself too, because the wait tells of it a moment later.
  const hasClosed = (): boolean =>
    closing.signal.aborted || scope.ports.signedIn.findClose(scope.session.sessionID) !== null;

  return new Response(buildClosingBody(read.bytes, hasClosed, closing.endWait), {
    headers: {
      'content-type': pickServedType(read.file.mediaType),
      'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(read.file.name)}`,
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
    },
  });
}
