import type { ImpClient } from '@impz/client';
import { ORPCError, createImpClient, openReverseForward } from '@impz/client';
import { isRecord, toExactOptional } from '@zgeoff/std';
import type { ImpPort } from '../types.ts';

export interface ImpConnection {
  readonly url: string;
  readonly token: string;
}

// The one place that speaks @impz/client.
export function buildImpPort(connection: ImpConnection): ImpPort {
  const client = createImpClient({ url: connection.url, token: connection.token });

  return {
    readFeatures: (signal) => readFeatures(client, signal),
    createImp: async (input) => {
      await withHostError('create', () =>
        client.imps.create({
          ...input,
          labels: { ...input.labels },
          policy: { mode: input.policy, allow: [] },
          backup: false,
        }),
      );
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
      try {
        await client.imps.sleep({ name });
      } catch (error) {
        requireNotFound(error);
      }
    },
    wakeImp: async (name) => {
      await withHostError('wake', () => client.requireAwake(name));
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
      try {
        await client.imps.destroy({ name });
      } catch (error) {
        requireNotFound(error);
      }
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
    hasPublicEgress: check.info.features?.publicEgress === true,
  };
}

// impd's refusal, such as RAM_BUDGET_EXCEEDED, arrives as an ORPCError named plain Error, so the
// error is thrown again with the call, impd's code and its message.
async function withHostError(call: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (error) {
    if (error instanceof ORPCError) {
      const issues = collectIssueMessages(error.data);

      throw new Error(`impd refused the ${call}: ${String(error.code)} ${error.message}${issues}`, {
        cause: error,
      });
    }

    throw error;
  }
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

function requireNotFound(error: unknown): void {
  if (!(error instanceof ORPCError && error.code === 'NOT_FOUND')) {
    throw error;
  }
}
