import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readErrorStatus } from '@heynixie/contract';
import { parseLogLines } from '@heynixie/logger';
import invariant from 'tiny-invariant';
import { buildCheckClient } from './build-check-client.ts';
import { collectImageFailures } from './collect-image-failures.ts';
import { enrolCheckDevice } from './enrol-check-device.ts';
import { parseOperatorCode } from './parse-operator-code.ts';
import { readClientPage } from './read-client-page.ts';
import type { CheckConnection, RunResult, ServedObservations } from './types.ts';

// Each container is locked down as a deployment should be: read-only root, no network and no
// capabilities. The tmpfs at /tmp suits only this check, whose store is new and small. A deployment
// keeps SQLite's temporary files on disk, because its journal can span gigabytes.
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

// Drives the image named by NIXIE_IMAGE through install, start, restart, serving and its refusals on
// a throwaway volume and folder, and exits 1 with one line per expectation it missed.
async function runImageCheck(
  image: string,
  sandboxImages: Readonly<Record<string, string>>,
): Promise<number> {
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
    const sandboxManifest = runDocker(['run', '--rm', ...hardened, image, 'sandbox-manifest']);
    const encoderCheck = runDocker(['run', '--rm', ...hardened, image, 'check-encoder']);

    const served = await runServedCheck(image, withKey(rootKey));

    const failures = collectImageFailures({
      user,
      appFiles,
      install,
      reinstall,
      start,
      restart,
      wrongKey,
      missingKey,
      sandboxManifest,
      sandboxImages,
      encoderCheck,
      served,
    });

    for (const failure of failures) {
      console.log(`::error::${failure}`);
    }

    if (failures.length === 0) {
      console.log(
        `${image} installs, restarts, refuses a wrong or missing key, names its sandbox images, matches by meaning with its encoder, and serves the client and your operations to a device signed in with an operator code`,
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

      if (parseLogLines(logs).some((line) => line.event === 'nixie.running') || state !== 'true') {
        break;
      }

      await Bun.sleep(200);
    }

    await whileRunning?.(container);

    runDocker(['stop', '-t', '10', container]);

    const exitCode = Number(runDocker(['wait', container]).output.trim());

    return { exitCode, output: runDocker(['logs', container]).output };
  } finally {
    runDocker(['rm', '-f', container]);
  }
}

// Starts the host on a port so it serves the API and the web client, enrols a device with a code from
// nixie enrol-code, and lists its operations, as the owner's client would. This run shares the
// runner's network, so the runner reaches the container's loopback; it keeps every other hardening.
async function runServedCheck(image: string, args: readonly string[]): Promise<ServedObservations> {
  const port = readFreePort();
  const url = `http://localhost:${String(port)}`;
  const connection: CheckConnection = { url, clientName: 'image-check', fetch };

  const onHostNetwork = [
    ...args.map((arg) => (arg === 'none' ? 'host' : arg)),
    '-e',
    `NIXIE_PORT=${String(port)}`,
  ];

  let pageFailures = ['no client page'];
  let operations: readonly string[] = [];
  let refusedStatus: number | null = null;

  const run = await runUntilStopped(image, onHostNetwork, async (container) => {
    const page = await fetch(url);

    pageFailures = await readClientPage(url, page, fetch);

    const token = await enrolCheckDevice(connection, {
      clientActionID: crypto.randomUUID(),
      code: readOperatorCode(container),
      deviceName: 'Image check',
    });

    const listed = await buildCheckClient(connection, token).operations.list({});

    operations = listed.operations.map((listing) => listing.operation);

    const refused = await buildCheckClient(connection, `other-${token}`)
      .operations.list({})
      .catch((error: unknown) => error);

    refusedStatus = readErrorStatus(refused) ?? null;
  });

  return { run, url, pageFailures, operations, refusedStatus };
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
  return parseOperatorCode(runDocker(['exec', container, 'nixie', 'enrol-code']).output);
}

if (import.meta.main) {
  const image = process.env['NIXIE_IMAGE'];

  if (image === undefined || image === '') {
    console.error(
      'usage: NIXIE_IMAGE=<image reference> [CODE_IMAGE=<image reference>] [COMPUTER_IMAGE=<image reference>] [RENDER_IMAGE=<image reference>] bun run-image-check.ts',
    );

    process.exit(2);
  }

  const code = process.env['CODE_IMAGE'] ?? '';
  const computer = process.env['COMPUTER_IMAGE'] ?? '';
  const draw = process.env['RENDER_IMAGE'] ?? '';

  const exitCode = await runImageCheck(image, {
    ...(code === '' ? {} : { code }),
    ...(computer === '' ? {} : { computer }),
    ...(draw === '' ? {} : { draw }),
  });

  process.exit(exitCode);
}
