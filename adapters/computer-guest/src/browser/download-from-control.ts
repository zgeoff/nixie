import type { GuestAsk } from '@heynixie/computer-wire';
import { toSettledResult } from '@zgeoff/std';
import type { Download } from 'playwright-core';
import { readPage } from '../page/read-page.ts';
import { toOrigin } from '../page/to-origin.ts';
import { readAccountFile } from '../shell/read-account-file.ts';
import type { TerminalAccount } from '../shell/terminal-account.ts';
import { readExpectedControl, stopChanged } from './act-on-control.ts';
import type { TabReply } from './build-stop.ts';
import { buildStop } from './build-stop.ts';
import { ACTION_LIMIT_MS } from './constants.ts';
import type { FoundControl } from './read-control.ts';
import { runInput } from './run-input.ts';
import type { RunAct } from './settle-by-abort.ts';
import type { BrowserState, Tab } from './types.ts';
import type { DownloadSize } from './watch-download-size.ts';
import { watchDownloadSize } from './watch-download-size.ts';

export type WrittenDownload =
  | { readonly kind: 'written'; readonly path: string }
  | { readonly kind: 'failed'; readonly reason: 'disk-full' | 'failed' };

// Saves a file in the desktop's folder under a name of the site's choosing, and gives the path it
// got there.
export type WriteDownload = (name: string, bytes: Uint8Array) => Promise<WrittenDownload>;

export interface DownloadContext {
  readonly checkDownload?: (origin: string) => Promise<boolean>;
  readonly state: Pick<BrowserState, 'account'>;
  readonly writeDownload: WriteDownload;
  readonly signal: AbortSignal;
  readonly runAct: RunAct;
}

// for the press and the whole file, so that the asks behind this one get their turn
const WHOLE_LIMIT_MS = 50_000;

// Presses a control and saves the file that it brings.
export async function downloadFromControl(
  tab: Tab,
  ask: Extract<GuestAsk, { kind: 'download' }>,
  context: DownloadContext,
): Promise<TabReply> {
  const found = await readExpectedControl(tab, ask);

  if (found === null) {
    return stopChanged(tab);
  }

  const signal = AbortSignal.any([context.signal, AbortSignal.timeout(WHOLE_LIMIT_MS)]);

  const size = await watchDownloadSize(tab, found.frame, ask.maxBytes);

  try {
    return await runDownload(tab, found, {
      maxBytes: ask.maxBytes,
      account: context.state.account,
      writeDownload: context.writeDownload,
      checkDownload: context.checkDownload,
      runAct: context.runAct,
      signal,
      size,
    });
  } finally {
    size.stop();
  }
}

interface DownloadRun {
  readonly checkDownload: DownloadContext['checkDownload'];
  readonly maxBytes: number;
  readonly account: TerminalAccount;
  readonly writeDownload: WriteDownload;
  readonly signal: AbortSignal;
  readonly runAct: RunAct;
  readonly size: DownloadSize;
}

const DOWNLOAD_WAIT_MS = 30_000;

async function runDownload(tab: Tab, found: FoundControl, run: DownloadRun): Promise<TabReply> {
  tab.gate.takeRefusal(tab.frameID);

  const waiting = toSettledResult(tab.page.waitForEvent('download', { timeout: DOWNLOAD_WAIT_MS }));

  const pressed = await toSettledResult(
    run.runAct(() => runInput(found.frame, () => startDownload(found))),
  );

  if (pressed.status === 'rejected') {
    return buildStop('failed', { mayHaveActed: true });
  }

  if (pressed.value === 'given-up') {
    return buildStop('failed');
  }

  const started = await Promise.race([waiting, awaitAbort(run.signal)]);

  if (started === 'aborted') {
    return buildStop('failed', { mayHaveActed: true });
  }

  if (started.status === 'rejected') {
    const refusal = tab.gate.takeRefusal(tab.frameID);

    return buildStop(refusal ?? 'no-download', { mayHaveActed: true });
  }

  return keepDownload(tab, started.value, run);
}

// A plain link is never pressed, because a script could handle it. A link of the guest's own, which
// stands in no document, saves its file in its place.
async function startDownload(found: FoundControl): Promise<void> {
  if (!found.facts.isPlainLink) {
    // oxlint-disable-next-line typescript/no-deprecated -- a click still waits for the site's answer, until Playwright drops the option
    await found.element.click({ timeout: ACTION_LIMIT_MS, noWaitAfter: true });

    return;
  }

  const name = await found.element.getAttribute('download');

  await found.frame.evaluate(`(() => {
    const link = document.createElement('a');
    const name = ${JSON.stringify(name)};
    link.href = ${JSON.stringify(found.facts.address)};
    if (name !== null) link.download = name;
    link.click();
  })()`);
}

function awaitAbort(signal: AbortSignal): Promise<'aborted'> {
  const aborted = Promise.withResolvers<'aborted'>();

  if (signal.aborted) {
    aborted.resolve('aborted');
  }

  signal.addEventListener('abort', () => {
    aborted.resolve('aborted');
  });

  return aborted.promise;
}

async function keepDownload(tab: Tab, download: Download, run: DownloadRun): Promise<TabReply> {
  // the path rejects for a download that failed or was kept in
  const arrived = await Promise.race([
    toSettledResult(download.path()),
    run.size.passed,
    awaitAbort(run.signal),
  ]);

  if (arrived === 'too-large' || arrived === 'aborted') {
    await toSettledResult(download.cancel());

    const reason = arrived === 'aborted' ? 'failed' : arrived;

    return buildStop(reason, { mayHaveActed: true });
  }

  if (arrived.status === 'rejected') {
    const refusal = tab.gate.takeRefusal(tab.frameID);

    return buildStop(refusal ?? 'failed', { mayHaveActed: true });
  }

  try {
    const bytes = await readAccountFile(run.account, arrived.value, run.maxBytes);

    if (typeof bytes === 'string') {
      const reason = bytes === 'missing' ? 'failed' : bytes;

      return buildStop(reason, { mayHaveActed: true });
    }

    const from = toOrigin(download.url());

    if (run.checkDownload !== undefined && !(await run.checkDownload(from))) {
      return buildStop('failed', { mayHaveActed: true });
    }

    const page = await readPage(tab, { withPicture: false });

    if (page === null) {
      return buildStop('gone', { mayHaveActed: true });
    }

    const written = await run.runAct(() =>
      run.writeDownload(buildDownloadName(download.suggestedFilename()), bytes),
    );

    if (written === 'given-up') {
      return buildStop('failed', { mayHaveActed: true });
    }

    if (written.kind === 'failed') {
      return buildStop(written.reason, { mayHaveActed: true });
    }

    return {
      kind: 'downloaded',
      from,
      path: written.path,
      bytes: bytes.byteLength,
      page,
    };
  } finally {
    await toSettledResult(download.delete());
  }
}

// a file system takes 255 bytes
const NAME_LIMIT_BYTES = 240;

// One plain file name out of the site's own, so it names no other folder and no hidden file.
export function buildDownloadName(suggested: string): string {
  const plain = suggested.replaceAll(/[\\/\p{Cc}]/gu, '_');
  const name = cutToBytes(plain, NAME_LIMIT_BYTES).replace(/^\.+/u, '').trim();

  return name === '' ? 'download' : name;
}

// The end of a text, with no part of a character that the cut went through.
function cutToBytes(text: string, limit: number): string {
  const bytes = Buffer.from(text).subarray(-limit);

  // each byte of a character but its first starts with the bits 10
  const start = bytes.findIndex((byte) => byte < 0x80 || byte >= 0xc0);

  return bytes.subarray(Math.max(0, start)).toString('utf8');
}
