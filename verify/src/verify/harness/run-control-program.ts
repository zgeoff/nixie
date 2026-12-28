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
import { CODING_SERVICE_ORIGIN, GEMINI_ORIGIN } from './constants.ts';
import type { BackupJob } from './create-backup-job.ts';
import { createLog } from './create-log.ts';
import { createNixieRunner } from './create-nixie-runner.ts';
import type { NixieRunner } from './create-nixie-runner.ts';
import { runStoreRestore } from './run-store-restore.ts';
import { serveControl } from './serve-control.ts';
import { startCodingAPI } from './start-coding-api.ts';
import { startGeminiAPI } from './start-gemini-api.ts';
import { startGoogleAPI } from './start-google-api.ts';
import { startImageAPI } from './start-image-api.ts';
import { startMailAPI } from './start-mail-api.ts';
import { startModelAPI } from './start-model-api.ts';
import { startPackageRegistry } from './start-package-registry.ts';
import { startSignInAPI } from './start-sign-in-api.ts';
import { startSpeechAPI } from './start-speech-api.ts';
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

  // where the browser goes in place of Google's page, or null where nixie reaches the real Google
  readonly googlePage: string | null;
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

  // The persona of each new store that the real model answers, or null for none. A store on the
  // scripted model gets none, so a check there sees nixie as it ships.
  readonly realModelPersona: string | null;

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

// What a command does around the supervisor's next start of nixie.
interface PlannedRestart {
  readonly beforeStart: () => Promise<void> | void;
  readonly afterStart: () => Promise<void> | void;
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

  // nixie reads the certificate that it trusts from a file, at each of its starts
  const trust = await mkdtemp(join(tmpdir(), 'nixie-trust-'));

  stack.defer(() => rm(trust, { recursive: true, force: true }));

  const trustPath = join(trust, 'cert.pem');

  const tls = await createTestCertificate(['localhost'], CERTIFICATE_DAYS);

  await writeFile(trustPath, tls.cert);

  const toolServer = startToolServer({ tls, port: options.toolServerPort });

  stack.defer(toolServer.stop);

  const time = { readSkippedMs: () => 0 };

  // Where the real model answers, a person may connect a number of their own.
  const texts =
    options.realModelURL === null
      ? startStandInTwilio({ nowMs: () => Date.now() + time.readSkippedMs() })
      : null;

  stack.defer(() => texts?.stop());

  // Where the real model answers, a person may sign in to a provider of their own.
  const signIn = options.realModelURL === null ? startSignInAPI() : null;

  stack.defer(() => signIn?.stop());

  const listener = options.realModelURL === null ? startStandInGemini() : null;

  stack.defer(() => listener?.stop());

  const coding = startCodingAPI(() => Date.now() + time.readSkippedMs());

  stack.defer(coding.stop);

  // It draws for nothing, so a check needs no key that works.
  const images = options.realModelURL === null ? startImageAPI() : null;

  stack.defer(() => images?.stop());

  const gemini =
    images === null || listener === null
      ? null
      : startGeminiAPI({ pictures: images.url, recordings: listener.url });

  stack.defer(() => gemini?.stop());

  const speech = options.realModelURL === null ? startSpeechAPI() : null;

  stack.defer(() => speech?.stop());

  // The real model reads the real web.
  const webAPI =
    options.realModelURL === null
      ? startWebAPI((address) => {
          writeRecord('web-site.asked', address);
        })
      : null;

  stack.defer(() => webAPI?.stop());

  // The real model gets it too, so no test build asks the real registry.
  const packages = await startPackageRegistry();

  stack.defer(packages.stop);

  // Where the real model answers, a person may connect a mailbox of their own.
  const mail =
    options.realModelURL === null ? startMailAPI(() => Date.now() + time.readSkippedMs()) : null;

  stack.defer(() => mail?.stop());

  // A mail that comes carries the time on nixie's clock.
  const google =
    options.realModelURL === null ? startGoogleAPI(() => Date.now() + nixie.readSkippedMs()) : null;

  stack.defer(() => google?.stop());

  const nixie = await createNixieRunner({
    cliPath: options.cliPath,
    env: {
      ...options.env,
      NIXIE_MODEL_BASE_URL: model.url,
      NIXIE_LOCAL_ORIGINS: new URL(model.url).origin,
      NIXIE_TEST_TOOL_SERVER: toolServer.connection,
      NIXIE_TEST_TOOL_SERVER_ORIGIN: toolServer.origin,
      NODE_EXTRA_CA_CERTS: trustPath,
    },
    standIns: {
      [CODING_SERVICE_ORIGIN]: coding.url,
      'https://registry.npmjs.org': packages.url,
      ...(texts === null ? {} : { 'https://api.twilio.com': texts.origin }),
      ...(signIn === null || images === null || gemini === null || speech === null
        ? {}
        : {
            'https://api.openai.com': images.url,
            'https://api.venice.ai': images.url,
            [GEMINI_ORIGIN]: gemini.url,
            'https://auth.openai.com': signIn.url,
            'https://chatgpt.com': signIn.url,
            'https://openrouter.ai': model.url,
            'https://api.grok.com': speech.url,
            ...webAPI?.standIns,
            ...mail?.standIns,
            ...google?.standIns,
          }),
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
    const app = await createAppClient(nixie.readLocalURL(), nixie.issueCode, (url, init) =>
      fetch(url, init),
    );

    if (options.realModelPersona !== null && nixie.readModel() === 'real') {
      await app.writeFirstPersona(options.realModelPersona);
    }

    return { app, seen: { sequence: 0, events: [] } };
  };

  current.session = await openSession();

  const running = { isRunning: true };
  const restart: { failure: Error | null } = { failure: null };
  const planned: { restart: PlannedRestart | null } = { restart: null };

  ignoreRejection(
    superviseNixie({
      stopped: options.stopped.signal,
      waitForExit: nixie.waitForExit,
      restart: async () => {
        const plan = planned.restart;

        if (plan === null) {
          await nixie.start();

          return;
        }

        const changed = await toSettledResult(Promise.try(plan.beforeStart));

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

        await plan.afterStart();

        planned.restart = null;

        if (changed.status === 'rejected') {
          plan.done.reject(changed.reason);
        } else {
          plan.done.resolve();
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

  // The supervisor alone starts nixie, so this stops it and waits for the supervisor's next start.
  const runRestart = async (plan: Omit<PlannedRestart, 'done'>): Promise<void> => {
    if (planned.restart !== null || !running.isRunning) {
      throw new Error('nixie is starting: wait for it to serve, then run the command again');
    }

    const done = Promise.withResolvers<void>();

    planned.restart = { ...plan, done };

    await nixie.stop();

    await done.promise;
  };

  const runReset = async (asked: ModelKind | undefined): Promise<ModelKind> => {
    const kind = asked ?? firstModel;

    if (options.resetRefusal !== null) {
      throw new Error(options.resetRefusal);
    }

    if (kind === 'real' && options.realModelURL === null) {
      throw new Error('this target runs no real model');
    }

    await runRestart({
      beforeStart: async () => {
        toolServer.update('on');

        await nixie.reset(kind);

        model.reset(kind);
        signIn?.update('waiting');
        coding.reset();
        mail?.reset();
        texts?.messages.splice(0);
        speech?.setDown(false);
      },
      afterStart: async () => {
        current.session = await openSession();
      },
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

    await runRestart({
      beforeStart: () => runStoreRestore(nixie, model, folder, setsStoreAside),
      afterStart: async () => {
        current.session = await openSession();
      },
    });

    await rm(folder, { recursive: true });
  };

  const control = serveControl(
    buildControlHandlers({
      nixie,
      model,
      toolServer,
      texts,
      signIn,
      listener,
      coding,
      mail,
      google,
      speech,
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
        runRestart({
          beforeStart: () => {
            nixie.advanceClockWhileOff(skipMs);
          },
          afterStart: () => {},
        }),
      runReset,
      backupJob: options.backupJob,
      runRestore,
    }),
    { port: options.controlPort, routes: options.pickRoutes(nixie) },
  );

  stack.defer(() => control.stop(true));

  options.onServing({
    web,
    control: control.url.href,
    dataPath: nixie.dataPath,
    googlePage: google?.pageURL ?? null,
  });

  while (!options.stopped.signal.aborted) {
    // A reset or restore can serve a different store before its new session is ready.
    if (!running.isRunning) {
      await Bun.sleep(250);

      continue;
    }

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
