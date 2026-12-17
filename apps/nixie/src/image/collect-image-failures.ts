import { RUNNING_PREFIX, SERVED_OPERATIONS } from './constants.ts';
import type { ImageObservations } from './types.ts';

const DATA_PATH = '/data/nixie.db';

// Returns one line per expectation the image missed, and none when it met them all.
export function collectImageFailures(seen: ImageObservations): string[] {
  const failures: string[] = [];

  if (seen.user !== '10001') {
    failures.push(`the image runs as user ${seen.user}, not the nixie user 10001`);
  }

  if (
    seen.appFiles.join(',') !== 'encoder,main.js,model-guest.js,node_modules,sqlite-worker.js,web'
  ) {
    failures.push(
      `/app holds ${seen.appFiles.join(', ')}, not the encoder, the bundle main.js, the model guest, its node_modules, the store's SQLite worker and the web client`,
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
    if (run.exitCode !== 0 || run.output !== `${RUNNING_PREFIX}${DATA_PATH}\nstopped\n`) {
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

  if (seen.wrongKey.exitCode !== 1 || !seen.wrongKey.output.startsWith('refused key:')) {
    failures.push(`a start with another root key was not refused: ${seen.wrongKey.output}`);
  }

  if (
    seen.missingKey.exitCode !== 1 ||
    !seen.missingKey.output.startsWith('refused missing-root:')
  ) {
    failures.push(`a start with no root key was not refused: ${seen.missingKey.output}`);
  }

  return failures;
}

function collectServedFailures(seen: ImageObservations): string[] {
  const served = seen.served;
  const failures: string[] = [];
  const expected = `${RUNNING_PREFIX}${DATA_PATH}\nserving ${served.url}\n`;

  if (served.run.exitCode !== 0 || !served.run.output.startsWith(expected)) {
    failures.push(
      `the served start exited ${served.run.exitCode}, not 0 serving ${served.url}: ${served.run.output}`,
    );
  }

  if (!served.page.includes('<div id="root">')) {
    failures.push(
      `${served.url} did not serve the web client's page: ${served.page.slice(0, 200)}`,
    );
  }

  const missing = SERVED_OPERATIONS.filter((operation) => !served.operations.includes(operation));

  if (missing.length > 0) {
    failures.push(`a signed-in device did not list ${missing.join(', ')}`);
  }

  if (served.refusedStatus !== 401) {
    failures.push(`a wrong session token got ${String(served.refusedStatus)}, not 401`);
  }

  return failures;
}
