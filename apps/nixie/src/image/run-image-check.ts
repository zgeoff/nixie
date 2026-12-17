import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ContractClient } from '@heynixie/contract';
import { buildRPCLink, clientHeaderName, readErrorStatus } from '@heynixie/contract';
import type { Clock } from '@heynixie/core';
import { createORPCClient } from '@orpc/client';
import invariant from 'tiny-invariant';
import { installNixie } from '../install-nixie.ts';
import type { NixieConfig } from '../nixie-config.ts';
import { startNixie } from '../start-nixie.ts';
import { collectImageFailures } from './collect-image-failures.ts';
import { RUNNING_PREFIX, SERVED_TEXTS } from './constants.ts';
import type { RunResult, ServedObservations } from './types.ts';

// Each container runs as a deployment should: read-only root, a tmpfs for SQLite's temp files, no
// network and no capabilities.
const hardened = [
  '--read-only',
  '--tmpfs',
  '/tmp',
  '--network',
  'none',
  '--cap-drop',
  'ALL',
  '--security-opt',
  'no-new-privileges',
];

const keyMount = '/run/secrets/nixie-root-key';
const reminderText = 'image check: sow the basil seeds';

// Drives the image named by NIXIE_IMAGE through install, start, restart and its refusals on a
// throwaway volume and folder, and exits 1 with one line per expectation it missed.
async function runImageCheck(image: string): Promise<number> {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-image-'));
  const volume = `nixie-image-check-${crypto.randomUUID()}`;

  try {
    const rootKey = writeKey(folder, 'root.key', 0o644);
    const otherKey = writeKey(folder, 'other.key', 0o644);

    // the first run of an absent image prints the pull's progress into its output, so fetch an
    // absent image first; a local build is used as it is
    if (runDocker(['image', 'inspect', image]).exitCode !== 0) {
      const pulled = runDocker(['pull', '--quiet', image]);

      invariant(pulled.exitCode === 0, `docker pull failed: ${pulled.output}`);
    }

    runDocker(['volume', 'create', volume]);

    const onVolume = [...hardened, '-v', `${volume}:/data`];
    const withKey = (key: string) => [...onVolume, '-v', `${key}:${keyMount}:ro`];
    const user = runDocker(['run', '--rm', '--entrypoint', 'id', image, '-u']).output.trim();

    const appFiles = runDocker(['run', '--rm', '--entrypoint', 'ls', image, '/app'])
      .output.trim()
      .split('\n');

    const install = runDocker(['run', '--rm', ...withKey(rootKey), image, 'install']);
    const reinstall = runDocker(['run', '--rm', ...withKey(rootKey), image, 'install']);

    const start = await runUntilStopped(image, withKey(rootKey));
    const restart = await runUntilStopped(image, withKey(rootKey));

    const wrongKey = runDocker(['run', '--rm', ...withKey(otherKey), image, 'start']);
    const missingKey = runDocker(['run', '--rm', ...onVolume, image, 'start']);
    const encoderCheck = runDocker(['run', '--rm', ...hardened, image, 'check-encoder']);

    const served = await runServedCheck(image, withKey(rootKey));
    const delivery = await runDeliveryCheck(image, folder);

    const failures = collectImageFailures(
      {
        user,
        appFiles,
        install,
        reinstall,
        start,
        restart,
        wrongKey,
        missingKey,
        encoderCheck,
        served,
        ...delivery,
      },
      reminderText,
    );

    for (const failure of failures) {
      console.log(`::error::${failure}`);
    }

    if (failures.length === 0) {
      console.log(
        `${image} installs, restarts, refuses a wrong or missing key, matches by meaning with its encoder, serves the owner's client, and delivers a due reminder once`,
      );
    }

    return failures.length === 0 ? 0 : 1;
  } finally {
    runDocker(['volume', 'rm', '-f', volume]);
    rmSync(folder, { recursive: true, force: true });
  }
}

function writeKey(folder: string, name: string, mode: number): string {
  const path = join(folder, name);

  writeFileSync(path, crypto.getRandomValues(new Uint8Array(32)), { mode });

  return path;
}

function runDocker(args: readonly string[]): RunResult {
  const result = Bun.spawnSync(['docker', ...args], { stderr: 'pipe' });

  return {
    exitCode: result.exitCode,
    output: result.stdout.toString() + result.stderr.toString(),
  };
}

// Starts the host in a container, waits for it to report running, then stops it with SIGTERM as a
// deployment's restart would, and returns its exit code and log.
async function runUntilStopped(
  image: string,
  args: readonly string[],
  whileRunning?: (container: string) => Promise<void>,
): Promise<RunResult> {
  const started = runDocker(['run', '-d', ...args, image, 'start']);
  const container = started.output.trim();

  invariant(started.exitCode === 0, `docker run failed: ${started.output}`);

  try {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const logs = runDocker(['logs', container]).output;
      const state = runDocker(['inspect', '-f', '{{.State.Running}}', container]).output.trim();

      if (logs.startsWith(RUNNING_PREFIX) || state !== 'true') {
        break;
      }

      await Bun.sleep(200);
    }

    // a due timer fires on the host's first scheduling pass, which runs once start returns
    await Bun.sleep(2000);

    await whileRunning?.(container);

    runDocker(['stop', '-t', '10', container]);

    const exitCode = Number(runDocker(['wait', container]).output.trim());

    return { exitCode, output: runDocker(['logs', container]).output };
  } finally {
    runDocker(['rm', '-f', container]);
  }
}

// Starts the host on a port so it serves the API and the web client, enrols a device with a code from
// nixie enrol-code, then posts through the API and signs in and posts through Chrome, as the owner would. This run shares the runner's
// network, so the runner reaches the container's loopback; it keeps every other hardening.
async function runServedCheck(image: string, args: readonly string[]): Promise<ServedObservations> {
  const port = readFreePort();
  const url = `http://127.0.0.1:${String(port)}`;

  const onHostNetwork = [
    ...args.map((arg) => (arg === 'none' ? 'host' : arg)),
    '-e',
    `NIXIE_PORT=${String(port)}`,
  ];

  let page = '';
  let texts: readonly string[] = [];
  let refusedStatus: number | null = null;
  let isShownInBrowser = false;

  const run = await runUntilStopped(image, onHostNetwork, async (container) => {
    page = await fetch(url).then((response) => response.text());

    const token = await enrolDevice(url, readOperatorCode(container));

    const client = buildClient(url, token);

    await client.conversation.send({
      clientMessageID: crypto.randomUUID(),
      text: SERVED_TEXTS[0],
    });

    isShownInBrowser = await postInBrowser(url, readOperatorCode(container), SERVED_TEXTS[1]);

    const read = await client.conversation.read({});

    texts = read.messages.flatMap((message) => (message.state === 'present' ? [message.text] : []));

    const refused = await buildClient(url, `other-${token}`)
      .conversation.read({})
      .catch((error: unknown) => error);

    refusedStatus = readErrorStatus(refused) ?? null;
  });

  return { run, url, page, texts, refusedStatus, isShownInBrowser };
}

function readFreePort(): number {
  const probe = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() });
  const port = probe.port;

  void probe.stop(true);
  invariant(port !== undefined, 'no free port on the runner');

  return port;
}

// The operator's command, run in the container as a deployment's operator would.
function readOperatorCode(container: string): string {
  const printed = runDocker(['exec', container, 'nixie', 'enrol-code']).output;
  const code = /^enrolment code (?<code>\S+),/u.exec(printed)?.groups?.['code'];

  invariant(code !== undefined, `nixie enrol-code printed no code: ${printed}`);

  return code;
}

async function enrolDevice(url: string, code: string): Promise<string> {
  const enrolled = await buildClient(url, null).sessions.enrol({
    clientActionID: crypto.randomUUID(),
    code,
    deviceName: 'Image check',
    tokenDelivery: 'bearer',
  });

  invariant(enrolled.token !== undefined, 'the enrolment sent no bearer token');

  return enrolled.token;
}

function buildClient(url: string, token: string | null) {
  return createORPCClient<ContractClient>(
    buildRPCLink({
      baseURL: url,
      fetch: (input, init) => fetch(input, init),
      headers: {
        [clientHeaderName]: 'image-check',
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
      },
    }),
  );
}

// Enrols a Chrome tab with its own code through the enrol form, as the owner would, posts the text,
// and reports whether the page then shows it.
async function postInBrowser(url: string, code: string, text: string): Promise<boolean> {
  const view = new Bun.WebView({ backend: 'chrome', width: 1280, height: 860 });

  try {
    await view.navigate(`${url}/`);

    if (
      !(await waitForPage(
        view,
        `document.querySelector('input[autocomplete=one-time-code]') !== null`,
      ))
    ) {
      return false;
    }

    await view.click('input[autocomplete=one-time-code]');
    await view.type(code);
    await view.press('Enter');

    if (!(await waitForPage(view, `document.querySelector('textarea') !== null`))) {
      return false;
    }

    await view.click('textarea');
    await view.type(text);
    await view.press('Enter');

    return await waitForPage(view, `document.body.innerText.includes(${JSON.stringify(text)})`);
  } finally {
    view.close();
  }
}

async function waitForPage(view: Bun.WebView, condition: string): Promise<boolean> {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    const isMet: unknown = await view.evaluate(condition);

    if (isMet === true) {
      return true;
    }

    await Bun.sleep(100);
  }

  return false;
}

// Seeds a store with a reminder already due by the real clock, and reads it back after each image
// run on a clock held before it falls due, so only the container can deliver it. The container runs
// as the host's user, so it can write the folder the host made.
async function runDeliveryCheck(image: string, folder: string) {
  const dataFolder = join(folder, 'data');
  const config = { dataPath: join(dataFolder, 'nixie.db'), rootKeyPath: join(folder, 'host.key') };

  writeKey(folder, 'host.key', 0o600);

  Bun.spawnSync(['mkdir', '-p', dataFolder]);

  const heldBack = createHeldClock(Date.now() - 120_000);
  const installed = installNixie(config, { clock: heldBack });

  invariant(installed.kind === 'installed', 'the host could not install the seed store');

  const dueAtMs = heldBack.now() + 60_000;

  const set = await callAsOwner(config, heldBack, (client) =>
    client.call('reminders.set', { text: reminderText, dueAtMs }),
  );

  invariant(set.kind === 'done' && set.value.kind === 'set', 'the host could not set the reminder');

  const asHost = [
    ...hardened,
    '--user',
    `${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}`,
    '-v',
    `${dataFolder}:/data`,
    '-v',
    `${config.rootKeyPath}:${keyMount}:ro`,
  ];

  const firstRun = await runUntilStopped(image, asHost);
  const delivered = await readReminderTexts(config, heldBack);
  const secondRun = await runUntilStopped(image, asHost);
  const deliveredAfterRestart = await readReminderTexts(config, heldBack);

  return { deliveryRuns: [firstRun, secondRun], delivered, deliveredAfterRestart };
}

type OwnerClient = ReturnType<
  Extract<Awaited<ReturnType<typeof startNixie>>, { kind: 'running' }>['client']
>;

// A clock whose time never moves; its sleep waits in real time, so a worker loop still yields.
function createHeldClock(nowMs: number): Clock {
  return {
    now: () => nowMs,
    sleep: async (durationMs, signal) => {
      if (!signal.aborted) {
        await Promise.race([
          Bun.sleep(durationMs),
          new Promise((resolve) => {
            signal.addEventListener('abort', resolve, { once: true });
          }),
        ]);
      }
    },
  };
}

async function callAsOwner<T>(
  config: NixieConfig,
  clock: Clock,
  call: (client: OwnerClient) => Promise<T>,
): Promise<T> {
  const host = await startNixie(config, { clock });

  invariant(host.kind === 'running', 'the host could not start the seed store');

  try {
    const owner = host.actors().find((actor) => actor.role === 'owner');

    invariant(owner, 'the seed store has no owner');

    return await call(host.client(owner));
  } finally {
    await host.stop();

    host.cleanup();
  }
}

async function readReminderTexts(config: NixieConfig, clock: Clock): Promise<string[]> {
  const read = await callAsOwner(config, clock, (client) => client.call('conversation.read', {}));

  invariant(read.kind === 'done', 'the host could not read the conversation');

  return read.value.flatMap((message) =>
    message.author.kind === 'sender' &&
    message.author.sender === 'reminders' &&
    message.state === 'present'
      ? [message.text]
      : [],
  );
}

if (import.meta.main) {
  const image = process.env['NIXIE_IMAGE'];

  if (image === undefined || image === '') {
    console.error('usage: NIXIE_IMAGE=<image reference> bun run-image-check.ts');
    process.exit(2);
  }

  const exitCode = await runImageCheck(image);

  process.exit(exitCode);
}
