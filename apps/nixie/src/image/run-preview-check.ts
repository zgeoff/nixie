import { join } from 'node:path';
import invariant from 'tiny-invariant';
import { buildCheckClient } from './build-check-client.ts';
import { collectClientFailures } from './collect-client-failures.ts';
import { enrolCheckDevice } from './enrol-check-device.ts';
import { parseOperatorCode } from './parse-operator-code.ts';
import { runPreviewBrowserCheck } from './run-preview-browser-check.ts';
import { runPreviewModelCheck } from './run-preview-model-check.ts';
import type { CheckConnection } from './types.ts';

const composePath = join(import.meta.dir, '..', '..', '..', '..', 'preview', 'compose.yaml');

async function runPreviewCheck(url: string): Promise<number> {
  const health = await fetch(`${url}/health/ready`);
  const browserFailures = await runPreviewBrowserCheck(url, fetch);

  const connection: CheckConnection = { url, clientName: 'preview-check', fetch };

  const token = await enrolCheckDevice(connection, {
    clientActionID: crypto.randomUUID(),
    code: readPreviewCode(),
    deviceName: 'Preview check',
  });

  const listed = await buildCheckClient(connection, token).operations.list({});

  const failures = collectClientFailures({
    url,
    pageFailures: browserFailures,
    operations: listed.operations.map((listing) => listing.operation),
  });

  // Only the containers share the gateway's loopback. Use nixie's own settings.
  const model = runCompose([
    'exec',
    '-T',
    'nixie',
    'bun',
    '-e',
    `await (${runPreviewModelCheck.toString()})(process.env, fetch)`,
  ]);

  if (model.exitCode !== 0) {
    failures.push(`preview model route failed: ${model.stderr.toString().trim()}`);
  }

  if (health.status !== 200) {
    failures.unshift(`${url}/health/ready answered ${String(health.status)}, not 200`);
  }

  for (const failure of failures) {
    console.log(`::error::${failure}`);
  }

  if (failures.length === 0) {
    console.log(
      `the preview at ${url} serves the client, signs in browsers and devices, and reaches the model gateway`,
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
