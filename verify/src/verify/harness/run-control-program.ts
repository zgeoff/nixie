import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { startStandInGemini } from '@heynixie/listener-gemini/test-utils';
import { createTestCertificate } from '@heynixie/network/test-utils';
import { startStandInTwilio } from '@heynixie/texts-twilio/test-utils';
import { ignoreRejection, toSettledResult } from '@zgeoff/std';
import { createAppClient } from './app-client.ts';
import { buildControlHandlers } from './build-control-handlers.ts';
import type { AppSession } from './build-control-handlers.ts';
import type { BackupJob } from './create-backup-job.ts';
import { createLog } from './create-log.ts';
import { createNixieRunner } from './create-nixie-runner.ts';
import type { NixieRunner } from './create-nixie-runner.ts';
import { serveControl } from './serve-control.ts';
import { startImageAPI } from './start-image-api.ts';
import { startModelAPI } from './start-model-api.ts';
import { startSignInAPI } from './start-sign-in-api.ts';
import { startToolServer } from './start-tool-server.ts';
import { startWebAPI } from './start-web-api.ts';
import { superviseNixie } from './supervise-nixie.ts';
import type { ModelKind, RouteHandler } from './types.ts';
import { writeRecordLines } from './write-record-lines.ts';

interface ServingProgram {
  // the address that nixie names, which a browser opens
  readonly web: string;
  readonly control: string;
  readonly dataPath: string;
}

export interface ControlProgramOptions {
  readonly cliPath: string;

  // nixie's settings, without the address of its model
  readonly env: Readonly<Record<string, string | undefined>>;

  // 0 takes a free port
  readonly nixiePort: number;
  readonly controlPort: number;

  // A store keeps the address of the tool server, so a store that outlives this program needs a port
  // of its own.
  readonly toolServerPort: number;

  // where the real model answers, or null for the scripted model alone
  readonly realModelURL: string | null;

  // what nixie was built from, or null when the build can't tell
  readonly commit: string | null;

  // why this nixie can't start fresh, or null when it can
  readonly resetRefusal: string | null;

  // the job that ships nixie's backups, or null where nixie makes none
  readonly backupJob: BackupJob | null;

  // more routes for the control server, which answer any caller
  readonly pickRoutes: (
    nixie: Pick<NixieRunner, 'issueCode' | 'readLocalURL'>,
  ) => Readonly<Record<string, RouteHandler>>;

  readonly onServing: (serving: ServingProgram) => void;

  // aborted once something stops the program, and nixie with it
  readonly stopped: AbortController;
}

// less than a proxy waits for an answer
const logWaitMs = 20_000;

// longer than any target runs
const CERTIFICATE_DAYS = 365;

// What changes the store while nixie is down, before the supervisor starts it again.
interface PendingChange {
  readonly run: () => Promise<void>;

  // whether the verify CLI's own session outlives the change, as when only the clock moved
  readonly keepsSession: boolean;
  readonly done: PromiseWithResolvers<void>;
}

// Runs nixie, starts it again after each exit, and answers the verify CLI until something stops the
// program. It prints nixie's own lines, and a line per record of the conversation.
export async function runControlProgram(options: ControlProgramOptions): Promise<void> {
  // stops everything when this function ends, after a stop and after a failed start alike
  await using stack = new AsyncDisposableStack();

  const log = createLog(logWaitMs);

  const writeLine = (line: string): void => {
    log.add(line);
    process.stdout.write(`${line}\n`);
  };

  const firstModel = options.realModelURL === null ? 'scripted' : 'real';
  const current: { session: AppSession | null } = { session: null };

  // A line among the records of the conversation, for what a page doesn't say.
  const writeRecord = (kind: string, text: string): void => {
    writeLine(
      JSON.stringify({
        event: 'record',
        sequence: current.session?.seen.sequence ?? 0,
        kind,
        text,
      }),
    );
  };

  const model = startModelAPI({
    model: firstModel,
    realURL: options.realModelURL,
    onRefused: (reason) => {
      writeRecord('scripted-model.refused', reason);
    },
  });

  stack.defer(model.stop);

  // Where the real model answers, a person may sign in to a provider of their own.
  const signIn = options.realModelURL === null ? startSignInAPI() : null;

  stack.defer(() => signIn?.stop());

  // nixie reads the certificate that it trusts from a file, at each of its starts
  const trust = await mkdtemp(join(tmpdir(), 'nixie-trust-'));

  stack.defer(() => rm(trust, { recursive: true, force: true }));

  const trustPath = join(trust, 'cert.pem');

  const tls = await createTestCertificate(['localhost'], CERTIFICATE_DAYS);

  await writeFile(trustPath, tls.cert);

  const toolServer = startToolServer({ tls, port: options.toolServerPort });

  stack.defer(toolServer.stop);

  // The real model reads the real web.
  const webAPI =
    options.realModelURL === null
      ? startWebAPI((address) => {
          writeRecord('web-site.asked', address);
        })
      : null;

  stack.defer(() => webAPI?.stop());

  const listener = options.realModelURL === null ? startStandInGemini() : null;

  stack.defer(() => listener?.stop());

  // It draws for nothing, so a check needs no key that works.
  const images = listener === null ? null : startImageAPI(new URL(listener.url).origin);

  stack.defer(() => images?.stop());

  const time = { readSkippedMs: () => 0 };

  // Where the real model answers, a person may connect a number of their own.
  const texts =
    options.realModelURL === null
      ? startStandInTwilio({ nowMs: () => Date.now() + time.readSkippedMs() })
      : null;

  stack.defer(() => texts?.stop());

  const nixie = await createNixieRunner({
    cliPath: options.cliPath,
    env: {
      ...options.env,
      NIXIE_MODEL_BASE_URL: model.url,
      NIXIE_LOCAL_ORIGINS: `${new URL(model.url).origin} ${toolServer.origin}`,
      NIXIE_TEST_TOOL_SERVER: toolServer.signedIn,
      NODE_EXTRA_CA_CERTS: trustPath,
    },
    standIns:
      signIn === null || listener === null || images === null || texts === null
        ? {}
        : {
            'https://api.openai.com': images.url,
            'https://generativelanguage.googleapis.com': images.url,
            'https://auth.openai.com': signIn.url,
            'https://chatgpt.com': signIn.url,
            'https://openrouter.ai': model.url,
            'https://api.twilio.com': texts.origin,
            ...webAPI?.standIns,
          },
    port: options.nixiePort,
    model: firstModel,
    onLine: writeLine,
  });

  stack.defer(nixie.stop);

  time.readSkippedMs = nixie.readSkippedMs;

  model.reset(nixie.readModel());

  const web = await nixie.start();

  const openSession = async (): Promise<AppSession> => {
    const code = await nixie.issueCode();
    const app = await createAppClient(nixie.readLocalURL(), code);

    return { app, seen: { sequence: 0, events: [] } };
  };

  current.session = await openSession();

  const running = { isRunning: true };
  const restart: { failure: Error | null } = { failure: null };
  const change: { pending: PendingChange | null } = { pending: null };

  ignoreRejection(
    superviseNixie({
      stopped: options.stopped.signal,
      waitForExit: nixie.waitForExit,
      restart: async () => {
        const pending = change.pending;

        if (pending === null) {
          await nixie.start();

          return;
        }

        const changed = await toSettledResult(pending.run());

        // a restore that nixie refused left the store as it was, so nixie serves it again
        const started = await toSettledResult(nixie.start());

        if (started.status === 'rejected') {
          // a start that fails after a failed change fails because of it, so name both
          throw changed.status === 'rejected'
            ? new AggregateError(
                [changed.reason, started.reason],
                `the change failed, and so did the start after it: ${String(changed.reason)}`,
              )
            : started.reason;
        }

        if (!pending.keepsSession) {
          current.session = await openSession();
        }

        change.pending = null;

        if (changed.status === 'rejected') {
          pending.done.reject(changed.reason);
        } else {
          pending.done.resolve();
        }
      },
      onRunningChange: (isRunning) => {
        running.isRunning = isRunning;
      },
      onRestartFailed: (error) => {
        restart.failure = error;

        options.stopped.abort();
      },
    }),
    'onRestartFailed ends the program with the error',
  );

  // The supervisor alone starts nixie, so a change stops it and waits for the supervisor's next start.
  const runChange = async (run: () => Promise<void>, keepsSession = false): Promise<void> => {
    if (change.pending !== null || !running.isRunning) {
      throw new Error('nixie is starting: wait for it to serve, then run the command again');
    }

    const pending: PendingChange = {
      run,
      keepsSession,
      done: Promise.withResolvers<void>(),
    };

    change.pending = pending;

    await nixie.stop();

    await pending.done.promise;
  };

  const runReset = async (asked: ModelKind | undefined): Promise<ModelKind> => {
    const kind = asked ?? firstModel;

    if (options.resetRefusal !== null) {
      throw new Error(options.resetRefusal);
    }

    if (kind === 'real' && options.realModelURL === null) {
      throw new Error('this target runs no real model');
    }

    await runChange(async () => {
      await nixie.reset(kind);

      model.reset(kind);
      signIn?.update('waiting');
      texts?.messages.splice(0);
      toolServer.update('on');
    });

    return kind;
  };

  // The backup is fetched while nixie runs, so a fetch that fails changes nothing.
  const runRestore = async (
    job: BackupJob,
    snapshotID: string,
    setsStoreAside: boolean,
  ): Promise<void> => {
    const folder = join(dirname(nixie.dataPath), 'fetched');

    await rm(folder, { recursive: true, force: true });

    // a fetch that was cut short leaves it, and the next one refuses while it is there
    await rm(`${folder}.partial`, { recursive: true, force: true });

    await job.fetch(snapshotID, folder);

    await runChange(() => nixie.restore(folder, { setsStoreAside }));
    await rm(folder, { recursive: true });
  };

  const control = serveControl(
    buildControlHandlers({
      nixie,
      model,
      signIn,
      toolServer,
      listener,
      texts,
      log,
      commit: options.commit,
      isNixieRunning: () => running.isRunning,
      readSession: () => {
        if (current.session === null) {
          throw new Error('nixie is starting');
        }

        return current.session;
      },
      runOff: (skipMs) =>
        runChange(() => {
          nixie.advanceClockWhileOff(skipMs);

          return Promise.resolve();
        }, true),
      runReset,
      backupJob: options.backupJob,
      runRestore,
    }),
    { port: options.controlPort, routes: options.pickRoutes(nixie) },
  );

  stack.defer(() => control.stop(true));
  options.onServing({ web, control: control.url.href, dataPath: nixie.dataPath });

  while (!options.stopped.signal.aborted) {
    const session = current.session;

    try {
      await writeRecordLines(session.app, options.stopped.signal, session.seen, writeLine);
    } catch {
      // the stop signals the whole process group, so nixie stops and the stream fails; a kill stops
      // nixie too, and the supervisor starts it again
      await Bun.sleep(250);
    }
  }

  if (restart.failure !== null) {
    throw restart.failure;
  }
}
