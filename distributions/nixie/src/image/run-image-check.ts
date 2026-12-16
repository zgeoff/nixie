import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Clock } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { installNixie } from '../install-nixie.ts';
import type { NixieConfig } from '../nixie-config.ts';
import { startNixie } from '../start-nixie.ts';
import { collectImageFailures } from './collect-image-failures.ts';
import type { RunResult } from './types.ts';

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

    const delivery = await runDeliveryCheck(image, folder);

    const failures = collectImageFailures(
      { user, appFiles, install, reinstall, start, restart, wrongKey, missingKey, ...delivery },
      reminderText,
    );

    for (const failure of failures) {
      console.log(`::error::${failure}`);
    }

    if (failures.length === 0) {
      console.log(
        `${image} installs, restarts, refuses a wrong or missing key, and delivers a due reminder once`,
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
async function runUntilStopped(image: string, args: readonly string[]): Promise<RunResult> {
  const started = runDocker(['run', '-d', ...args, image, 'start']);
  const container = started.output.trim();

  invariant(started.exitCode === 0, `docker run failed: ${started.output}`);

  try {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const logs = runDocker(['logs', container]).output;
      const state = runDocker(['inspect', '-f', '{{.State.Running}}', container]).output.trim();

      if (logs.startsWith('running ') || state !== 'true') {
        break;
      }

      await Bun.sleep(200);
    }

    // a due timer fires on the host's first scheduling pass, which runs once start returns
    await Bun.sleep(2000);

    runDocker(['stop', '-t', '10', container]);

    const exitCode = Number(runDocker(['wait', container]).output.trim());

    return { exitCode, output: runDocker(['logs', container]).output };
  } finally {
    runDocker(['rm', '-f', container]);
  }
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
