import { SandboxHostError } from '@heynixie/sandbox';
import type { ImpClient } from '@impz/client';
import { ORPCError, createImpClient, openReverseForward } from '@impz/client';
import { sendToEitherImpd } from '../either-impd/send-to-either-impd';
import type { ImpPort } from '../types';

export interface ImpConnection {
  readonly url: string;

  readonly token: string;
}

export function buildImpPort(connection: ImpConnection): ImpPort {
  const client = createImpClient({
    url: connection.url,
    token: connection.token,
    fetch: sendToEitherImpd,
  });

  // With a fetch of its own, the client keeps Bun's idle limit of 360 s, and an image can take
  // longer to pull.
  const imageClient = createImpClient({ url: connection.url, token: connection.token });

  return {
    ...buildLifecycleCalls(client),
    readSecretHosts: async (secret) => {
      const secrets = await client.secrets.list();

      const found = secrets.find((row) => row.name === secret);

      return found ? found.rules.map((rule) => rule.host) : null;
    },
    readGrantable: async () => {
      const identity = await client.tokens.whoami();

      return {
        isAll: (identity.grants ?? []).some((grant) => grant.on === 'all'),
        names: identity.grantable,
      };
    },
    readSecretUpstreams: async (secret) => {
      const secrets = await client.secrets.list();

      const found = secrets.find((row) => row.name === secret);

      return found ? found.rules.map((rule) => rule.upstream ?? null) : null;
    },
    readGrants: async (name) => {
      const grants = await client.grants.details({ name });

      return grants.map((grant) => ({ secret: grant.secret, paths: grant.filter?.paths ?? null }));
    },
    addGrant: async (name, secret, filter) => {
      await client.grants.add({
        name,
        secret,
        ...(filter === undefined ? {} : { filter: { paths: [...filter.paths] } }),
      });
    },
    addSecret: async (secret) => {
      await client.secrets.add({
        name: secret.name,
        kind: 'custom',
        value: secret.value,
        rules: [
          {
            host: secret.host,
            header: secret.header,
            scheme: secret.scheme,
            ...(secret.upstream === undefined ? {} : { upstream: secret.upstream }),
          },
        ],
      });
    },
    removeSecret: async (name) => {
      await client.secrets.delete({ name });
    },
    listImages: async () => {
      const images = await client.images.list();

      return images.map((image) => ({ name: image.name, digest: image.digest, ref: image.ref }));
    },
    addImage: async (image) => {
      await imageClient.images.add({ ref: image.ref, name: image.name });
    },
    openExec: makeExecOpener(client),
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

type LifecycleCalls = Pick<
  ImpPort,
  'readFeatures' | 'createImp' | 'readImpBackup' | 'removeImp' | 'sleepImp' | 'wakeImp'
>;

function buildLifecycleCalls(client: ImpClient): LifecycleCalls {
  return {
    readFeatures: (signal) => readFeatures(client, signal),
    createImp: async (input) => {
      await withHostError('create', () =>
        client.imps.create({
          ...input,
          policy: { mode: input.policy.mode, allow: [...input.policy.allow] },
        }),
      );
    },
    readImpBackup: async (name) => {
      try {
        const imp = await client.imps.get({ name });

        // impd leaves the flag out for an imp that it backs up.
        return imp.backup !== false;
      } catch (error) {
        requireNotFound(error);

        return null;
      }
    },
    removeImp: async (name) => {
      try {
        await client.imps.destroy({ name });
      } catch (error) {
        requireNotFound(error);
      }
    },
    sleepImp: async (name) => {
      await client.imps.sleep({ name });
    },
    wakeImp: async (name) => {
      // One slow boot leaves an imp in error, and the client refuses to wake it by default, so a
      // sandbox whose disk nixie keeps would stay down until someone starts it by hand.
      await withHostError('wake', () => client.requireAwake(name, { restartError: true }));
    },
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
    publicEgress: check.info.features?.publicEgress === true,
    isEgressEnforced: check.info.egress?.isEnforced === true,
    hasBackupOptOut: check.info.features?.backupOptOut === true,
  };
}

// impd's refusal, such as RAM_BUDGET_EXCEEDED, arrives as an ORPCError whose name is plain Error,
// so a log line would not say which call failed or why. The error is rethrown with the call named.
async function withHostError(call: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (error) {
    if (error instanceof ORPCError) {
      throw new SandboxHostError(
        { call, code: String(error.code), hostMessage: error.message },
        { cause: error },
      );
    }

    throw error;
  }
}

function requireNotFound(error: unknown): void {
  if (!(error instanceof ORPCError && error.code === 'NOT_FOUND')) {
    throw error;
  }
}

function makeExecOpener(client: ImpClient): ImpPort['openExec'] {
  return async (name, argv, options) => {
    const handle = await client.openExec(name, argv, {
      env: options.env,
      killGraceMs: options.killGraceMs,
      ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
      ...(options.requireBroker ? { require: ['broker'] as const } : {}),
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
  };
}
