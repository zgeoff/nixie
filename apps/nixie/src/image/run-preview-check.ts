import { join } from 'node:path';
import invariant from 'tiny-invariant';
import { buildCheckClient } from './build-check-client.ts';
import { collectClientFailures } from './collect-client-failures.ts';
import { enrolCheckDevice } from './enrol-check-device.ts';
import { parseOperatorCode } from './parse-operator-code.ts';
import type { CheckConnection } from './types.ts';

const composePath = join(import.meta.dir, '..', '..', '..', '..', 'preview', 'compose.yaml');

// Drives the preview that preview/compose.yaml started, through its one origin: reads its health and
// the client's page, signs a device in with a code from the container, and lists its operations.
// Exits 1 with one line per expectation it missed.
async function runPreviewCheck(url: string): Promise<number> {
  const health = await fetch(`${url}/health/ready`);
  const page = await fetch(url).then((response) => response.text());

  const connection: CheckConnection = { url, clientName: 'preview-check', fetch };

  const token = await enrolCheckDevice(connection, {
    clientActionID: crypto.randomUUID(),
    code: readPreviewCode(),
    deviceName: 'Preview check',
  });

  const listed = await buildCheckClient(connection, token).operations.list({});

  const failures = collectClientFailures({
    url,
    page,
    operations: listed.operations.map((listing) => listing.operation),
  });

  if (health.status !== 200) {
    failures.unshift(`${url}/health/ready answered ${String(health.status)}, not 200`);
  }

  for (const failure of failures) {
    console.log(`::error::${failure}`);
  }

  if (failures.length === 0) {
    console.log(
      `the preview at ${url} is ready, and serves the client and your operations to a device signed in with a code from its container`,
    );
  }

  return failures.length === 0 ? 0 : 1;
}

// The command a person runs for a code, on the container that is up.
function readPreviewCode(): string {
  const nixie = '/app/apps/nixie/dist/fault-build/run-fault-nixie.js';
  const printed = runCompose(['exec', '-T', 'nixie', 'bun', nixie, 'enrol-code']);

  return parseOperatorCode(printed.stdout.toString() + printed.stderr.toString());
}

// The address and port that Docker publishes the running preview on, whatever the settings now are.
function readPreviewURL(): string {
  const printed = runCompose(['port', 'proxy', '8080']);
  const address = printed.stdout.toString().trim();

  invariant(
    printed.exitCode === 0 && address !== '',
    `no preview is running: ${printed.stderr.toString().trim()}. Run docker compose up --build --wait in preview/ first`,
  );

  // a preview on every interface answers on loopback, which no proxy setting sends elsewhere
  return `http://${address.replace('0.0.0.0:', '127.0.0.1:')}`;
}

function runCompose(args: readonly string[]) {
  return Bun.spawnSync(['docker', 'compose', '--file', composePath, ...args], { stderr: 'pipe' });
}

if (import.meta.main) {
  const exitCode = await runPreviewCheck(readPreviewURL());

  process.exit(exitCode);
}
