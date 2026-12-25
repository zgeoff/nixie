import { parseLogLines } from '@heynixie/logger';
import type { LogLine } from '@heynixie/logger';
import { collectClientFailures } from './collect-client-failures.ts';
import type { ImageObservations, RunResult } from './types.ts';

const DATA_PATH = '/data/nixie.db';
const RUNNING: LogLine = { event: 'nixie.running', dataPath: DATA_PATH };
const STOPPED: LogLine = { event: 'nixie.stopped' };

// Returns one line per expectation the image missed, and none when it met them all.
export function collectImageFailures(seen: ImageObservations): string[] {
  const failures: string[] = [];

  if (seen.user !== '10001') {
    failures.push(`the image runs as user ${seen.user}, not the nixie user 10001`);
  }

  if (
    seen.appFiles.join(',') !==
    'encoder,main.js,model-guest.js,node_modules,page-guest.js,script-check.js,script-guest.js,sqlite-worker.js,web'
  ) {
    failures.push(
      `/app holds ${seen.appFiles.join(', ')}, not the encoder, the bundle main.js, the model guest, its node_modules, the page guest, the script check, the script guest, the store's SQLite worker and the web client`,
    );
  }

  if (!isManifestOf(seen.sandboxManifest, seen.sandboxImages)) {
    failures.push(
      `sandbox-manifest exited ${seen.sandboxManifest.exitCode}, not 0 naming the Bun image and ${JSON.stringify(seen.sandboxImages)}: ${seen.sandboxManifest.output}`,
    );
  }

  if (seen.install.exitCode !== 0 || seen.install.output.trim() !== `installed ${DATA_PATH}`) {
    failures.push(`install exited ${seen.install.exitCode}: ${seen.install.output}`);
  }

  if (seen.reinstall.exitCode !== 1 || !seen.reinstall.output.startsWith('refused exists:')) {
    failures.push(`a second install was not refused: ${seen.reinstall.output}`);
  }

  for (const [name, run] of [
    ['start', seen.start],
    ['restart', seen.restart],
  ] as const) {
    if (run.exitCode !== 0 || !isWhole(run.output, [RUNNING, STOPPED])) {
      failures.push(
        `${name} exited ${run.exitCode}, not 0 after running and stopping: ${run.output}`,
      );
    }
  }

  failures.push(...collectServedFailures(seen));

  if (
    seen.encoderCheck.exitCode !== 0 ||
    !seen.encoderCheck.output.startsWith(
      'the encoder in /app/encoder encoded a query as 768 numbers and matched it by meaning',
    )
  ) {
    failures.push(
      `check-encoder exited ${seen.encoderCheck.exitCode}: ${seen.encoderCheck.output}`,
    );
  }

  if (seen.wrongKey.exitCode !== 1 || !isRefused(seen.wrongKey.output, 'key')) {
    failures.push(`a start with another root key was not refused: ${seen.wrongKey.output}`);
  }

  if (seen.missingKey.exitCode !== 1 || !isRefused(seen.missingKey.output, 'missing-root')) {
    failures.push(`a start with no root key was not refused: ${seen.missingKey.output}`);
  }

  return failures;
}

// Whether the image names the Bun image, by digest, and the sandbox images it was built with.
function isManifestOf(
  printed: RunResult,
  sandboxImages: ImageObservations['sandboxImages'],
): boolean {
  const model = /^\{"model":"(?<image>[^"]*\/bun:[^"]+@sha256:[\da-f]{64})"/u.exec(printed.output)
    ?.groups?.['image'];

  const expected = JSON.stringify({ model, ...sandboxImages });

  return printed.exitCode === 0 && model !== undefined && printed.output.trim() === expected;
}

// Whether the run printed these lines of the log and nothing else.
function isWhole(output: string, lines: readonly LogLine[]): boolean {
  // The last line ends in a newline too.
  const printed = output.split('\n').length - 1;

  return printed === lines.length && Bun.deepEquals(parseLogLines(output), lines);
}

function collectServedFailures(seen: ImageObservations): string[] {
  const served = seen.served;
  const failures: string[] = [];
  const expected = [RUNNING, { event: 'nixie.serving', url: served.url }];
  const begun = parseLogLines(served.run.output).slice(0, expected.length);

  if (served.run.exitCode !== 0 || !Bun.deepEquals(begun, expected)) {
    failures.push(
      `the served start exited ${served.run.exitCode}, not 0 serving ${served.url}: ${served.run.output}`,
    );
  }

  failures.push(...collectClientFailures(served));

  if (served.refusedStatus !== 401) {
    failures.push(`a wrong session token got ${String(served.refusedStatus)}, not 401`);
  }

  return failures;
}

function isRefused(output: string, reason: string): boolean {
  return parseLogLines(output).some(
    (line) => line.event === 'nixie.start_refused' && line['reason'] === reason,
  );
}
