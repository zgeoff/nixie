import { HostSilentError } from '@heynixie/sandbox';
import type { Changed, ImpClient } from '@impz/client';
import {
  ORPCError,
  OperationError,
  createImpClient,
  openReverseForward,
  waitForOperation,
} from '@impz/client';
import { isRecord, toExactOptional } from '@zgeoff/std';
import type { ImpExec, ImpPort } from '../types.ts';
import { isConnectionFailure } from './is-connection-failure.ts';

export interface ImpConnection {
  readonly url: string;
  readonly token: string;
}

// The one place that speaks @impz/client. impd can quote the token in an error, so each error leaves
// here without it. A call that reached no impd fails as a HostSilentError.
export function buildImpPort(connection: ImpConnection): ImpPort {
  const port = buildClientPort(connection);
  const token = connection.token;

  return {
    readFeatures: (signal) => waitWithoutToken(port.readFeatures(signal), token),
    createImp: (input) => waitWithoutToken(port.createImp(input), token),
    listImps: () => waitWithoutToken(port.listImps(), token),
    removeImp: (name) => waitWithoutToken(port.removeImp(name), token),
    readImpState: (name) => waitWithoutToken(port.readImpState(name), token),
    sleepImp: (name) => waitWithoutToken(port.sleepImp(name), token),
    wakeImp: (name) => waitWithoutToken(port.wakeImp(name), token),
    listImages: (signal) => waitWithoutToken(port.listImages(signal), token),
    addImage: (image, signal) => waitWithoutToken(port.addImage(image, signal), token),
    openExec: async (name, argv, options) => {
      const exec = await waitWithoutToken(port.openExec(name, argv, options), token);

      return toExecWithoutToken(exec, token);
    },
    openReverseForward: (name, guestPort, onConnection) => {
      const forward = port.openReverseForward(name, guestPort, onConnection);

      return { ...forward, listening: watchWithoutToken(forward.listening, token) };
    },
  };
}

function buildClientPort(connection: ImpConnection): ImpPort {
  const client = createImpClient({ url: connection.url, token: connection.token });

  return {
    readFeatures: (signal) => readFeatures(client, signal),
    createImp: async (input) => {
      await withHostError('create', async () => {
        const change = await client.imps.create({
          ...input,
          labels: { ...input.labels },
          policy: { mode: 'none', allow: [] },
          backup: false,
        });

        await waitForChange(client, change);
      });
    },
    readImpState: async (name) => {
      try {
        const imp = await client.imps.get({ name });

        return imp.state;
      } catch (error) {
        requireNotFound(error);

        return null;
      }
    },
    sleepImp: async (name) => {
      const change = await requestChange(() => client.imps.sleep({ name }));

      await withHostError('sleep', () => waitForChange(client, change));
    },
    wakeImp: async (name) => {
      await withHostError('wake', () => client.requireAwake(name, { restartError: true }));
    },
    listImps: async () => {
      const imps = await client.imps.list();

      return imps.map((imp) => ({
        name: imp.name,
        labels: imp.labels ?? {},
        image: imp.image,
        state: imp.state,
      }));
    },
    removeImp: async (name) => {
      const change = await requestChange(() => client.imps.remove({ name }));

      await withHostError('removal', () => waitForChange(client, change));
    },
    listImages: async (signal) => {
      const images = await client.images.list(undefined, toExactOptional({ signal }));

      return images.map((image) => ({ name: image.name, digest: image.digest, ref: image.ref }));
    },
    addImage: async (image, signal) => {
      await client.images.add({ ref: image.ref, name: image.name }, toExactOptional({ signal }));
    },
    openExec: async (name, argv, options) => {
      const handle = await client.openExec(name, argv, {
        env: options.env,
        killGraceMs: options.killGraceMs,
        ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
      });

      return {
        started: handle.started,
        stdout: handle.stdout,
        stderr: handle.stderr,
        write: handle.write,
        closeStdin: handle.closeStdin,
        sendSignal: handle.sendSignal,
        close: handle.close,
        exit: handle.exit,
      };
    },
    openReverseForward: (name, guestPort, onConnection) =>
      openReverseForward({
        baseUrl: connection.url,
        token: connection.token,
        name,
        guest: { network: 'tcp', port: guestPort },
        connect: (url, headers) => new WebSocket(url, { headers: { ...headers } }),
        onConnection,
      }),
  };
}

async function readFeatures(
  client: ImpClient,
  signal: AbortSignal | undefined,
): ReturnType<ImpPort['readFeatures']> {
  const options = signal === undefined ? {} : { signal };

  const check = await client.checkServer(options);

  if (!check.compatible) {
    throw new Error(`impd ${check.serverVersion} does not speak imp client ${check.clientVersion}`);
  }

  return {
    hasBackupOptOut: check.info.features?.backupOptOut === true,
    isEgressEnforced: check.info.egress?.isEnforced === true,
  };
}

// impd's refusal, such as RAM_BUDGET_EXCEEDED, arrives as an ORPCError named plain Error, so the
// error is thrown again with the call, impd's code and its message.
async function withHostError(call: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (error) {
    if (error instanceof ORPCError || error instanceof OperationError) {
      throw toHostError(call, error);
    }

    throw error;
  }
}

function toHostError(call: string, error: ORPCError<string, unknown> | OperationError): Error {
  const issues = error instanceof ORPCError ? collectIssueMessages(error.data) : '';

  return new Error(`impd refused the ${call}: ${error.code} ${error.message}${issues}`, {
    // impd's error can repeat the token in its payload. Keep only the code and message.
    cause: Object.assign(new Error(error.message), { code: error.code }),
  });
}

// impd names each field its input check refused, which the log needs to say what to fix.
function collectIssueMessages(data: unknown): string {
  const issues = isRecord(data) && Array.isArray(data['issues']) ? data['issues'] : [];

  const messages = issues
    .filter((issue) => isRecord(issue))
    .map((issue) => {
      const path = Array.isArray(issue['path']) ? issue['path'].join('.') : '';

      return `${path}: ${String(issue['message'])}`;
    });

  return messages.length === 0 ? '' : ` (${messages.join('; ')})`;
}

type ImpChange = Pick<Changed<unknown>, 'operationID'>;

// impd answers a change once it has stored the work, and goes on with it. It names no operation for
// a change that left nothing to do.
async function waitForChange(client: ImpClient, change: ImpChange | null): Promise<void> {
  if (change !== null && change.operationID !== null) {
    await waitForOperation(client, change.operationID);
  }
}

function requireNotFound(error: unknown): void {
  if (!(error instanceof ORPCError && error.code === 'NOT_FOUND')) {
    throw error;
  }
}

async function requestChange(ask: () => Promise<ImpChange>): Promise<ImpChange | null> {
  try {
    return await ask();
  } catch (error) {
    requireNotFound(error);

    return null;
  }
}

async function waitWithoutToken<T>(work: Promise<T>, token: string): Promise<T> {
  try {
    return await work;
  } catch (error) {
    removeToken(error, token);

    if (error instanceof Error && isConnectionFailure(error)) {
      throw new HostSilentError(error.message, { cause: error });
    }

    throw error;
  }
}

// Cuts the token in place, from the error and each cause, so a caller still reads the class, the
// status and the code.
function removeToken(error: unknown, token: string): void {
  // every text holds an empty token
  if (token === '') {
    return;
  }

  const seen = new Set<unknown>();

  for (let held = error; held instanceof Error && !seen.has(held); held = held.cause) {
    seen.add(held);

    if ('code' in held && typeof held.code === 'string' && held.code.includes(token)) {
      Object.defineProperty(held, 'code', {
        value: held.code.replaceAll(token, '[secret removed]'),
      });
    }

    if (held.message.includes(token)) {
      // defined, because a DOMException's message can't be assigned
      Object.defineProperty(held, 'message', {
        value: held.message.replaceAll(token, '[secret removed]'),
        configurable: true,
        writable: true,
      });
    }
  }
}

function toExecWithoutToken(exec: ImpExec, token: string): ImpExec {
  return {
    ...exec,
    started: watchWithoutToken(exec.started, token),
    write: (data) => waitWithoutToken(exec.write(data), token),
    closeStdin: () => waitWithoutToken(exec.closeStdin(), token),
    exit: watchWithoutToken(exec.exit, token),
  };
}

// For a promise that a caller may never await, whose rejection would then end the process.
function watchWithoutToken<T>(work: Promise<T>, token: string): Promise<T> {
  const waited = waitWithoutToken(work, token);

  void Promise.allSettled([waited]);

  return waited;
}
