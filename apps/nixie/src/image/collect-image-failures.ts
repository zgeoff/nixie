import { RUNNING_PREFIX, SERVED_TEXTS } from './constants.ts';
import type { ImageObservations } from './types.ts';

const installedLine = /^installed (?<id>[0-9a-f-]{36})$/mu;

// Returns one line per expectation the image missed, and none when it met them all.
export function collectImageFailures(seen: ImageObservations, reminderText: string): string[] {
  const failures: string[] = [];
  const installationID = installedLine.exec(seen.install.output)?.groups?.['id'];

  if (seen.user !== '10001') {
    failures.push(`the image runs as user ${seen.user}, not the nixie user 10001`);
  }

  if (seen.appFiles.join(',') !== 'encoder,main.js,model-guest.js,node_modules,web') {
    failures.push(
      `/app holds ${seen.appFiles.join(', ')}, not the encoder, the bundle main.js, the model guest, its node_modules and the web client`,
    );
  }

  if (seen.install.exitCode !== 0 || installationID === undefined) {
    failures.push(`install exited ${seen.install.exitCode}: ${seen.install.output}`);
  }

  if (seen.reinstall.exitCode !== 1 || !seen.reinstall.output.startsWith('refused check:')) {
    failures.push(`a second install was not refused: ${seen.reinstall.output}`);
  }

  for (const [name, run] of [
    ['start', seen.start],
    ['restart', seen.restart],
  ] as const) {
    const expected = `${RUNNING_PREFIX}${installationID ?? '<no installation>'}\nstopped; closed encoder, keyword-index, store`;

    if (run.exitCode !== 0 || !run.output.startsWith(expected)) {
      failures.push(`${name} exited ${run.exitCode}, not 0 with the installed ID: ${run.output}`);
    }
  }

  failures.push(...collectServedFailures(seen, installationID));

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

  if (seen.wrongKey.exitCode !== 1 || !seen.wrongKey.output.includes('key-mismatched')) {
    failures.push(`a start with another root key was not refused: ${seen.wrongKey.output}`);
  }

  if (seen.missingKey.exitCode !== 1 || !seen.missingKey.output.includes('missing-root')) {
    failures.push(`a start with no root key was not refused: ${seen.missingKey.output}`);
  }

  for (const [index, run] of seen.deliveryRuns.entries()) {
    if (run.exitCode !== 0 || !run.output.startsWith(RUNNING_PREFIX)) {
      failures.push(`delivery run ${index + 1} exited ${run.exitCode}: ${run.output}`);
    }
  }

  if (seen.delivered.join('\n') !== reminderText) {
    failures.push(`the image delivered [${seen.delivered.join(' | ')}], not the due reminder once`);
  }

  if (seen.deliveredAfterRestart.join('\n') !== reminderText) {
    failures.push(
      `after a restart the conversation holds [${seen.deliveredAfterRestart.join(' | ')}], not the reminder once`,
    );
  }

  return failures;
}

function collectServedFailures(
  seen: ImageObservations,
  installationID: string | undefined,
): string[] {
  const served = seen.served;
  const failures: string[] = [];
  const expected = `${RUNNING_PREFIX}${installationID ?? '<no installation>'}\nserving ${served.url}\n`;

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

  if (served.refusedStatus !== 401) {
    failures.push(`a wrong session token got ${String(served.refusedStatus)}, not 401`);
  }

  if (!served.isShownInBrowser) {
    failures.push('the browser did not sign in and show the message it posted');
  }

  if (served.texts.join('\n') !== SERVED_TEXTS.join('\n')) {
    failures.push(
      `the owner read [${served.texts.join(' | ')}] back, not the API's post then the browser's`,
    );
  }

  return failures;
}
