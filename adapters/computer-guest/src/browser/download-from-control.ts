import { readFile, stat } from 'node:fs/promises';
import type { GuestAsk } from '@heynixie/computer-wire';
import { toSettledResult } from '@zgeoff/std';
import type { Download } from 'playwright-core';
import { readPage } from '../page/read-page.ts';
import { readExpectedControl, stopChanged } from './act-on-control.ts';
import type { TabReply } from './build-stop.ts';
import { buildStop } from './build-stop.ts';
import { ACTION_LIMIT_MS } from './constants.ts';
import type { Tab } from './types.ts';

// Saves a file in the desktop's folder under a name of the site's choosing, and gives the path it
// got there.
export type WriteDownload = (name: string, bytes: Uint8Array) => Promise<string>;

const DOWNLOAD_WAIT_MS = 30_000;

// Presses a control and saves the file that it brings.
export async function downloadFromControl(
  tab: Tab,
  ask: Extract<GuestAsk, { kind: 'download' }>,
  writeDownload: WriteDownload,
): Promise<TabReply> {
  const found = await readExpectedControl(tab, ask);

  if (found === null) {
    return stopChanged(tab, false);
  }

  tab.gate.takeRefusal(tab.frameID);

  const waiting = toSettledResult(tab.page.waitForEvent('download', { timeout: DOWNLOAD_WAIT_MS }));

  const pressed = await toSettledResult(found.element.click({ timeout: ACTION_LIMIT_MS }));

  if (pressed.status === 'rejected') {
    return buildStop('failed', { mayHaveActed: true });
  }

  const started = await waiting;

  if (started.status === 'rejected') {
    const refusal = tab.gate.takeRefusal(tab.frameID);

    return buildStop(refusal ?? 'no-download', { mayHaveActed: true });
  }

  return keepDownload(tab, started.value, { maxBytes: ask.maxBytes, writeDownload });
}

interface DownloadKeep {
  readonly maxBytes: number;
  readonly writeDownload: WriteDownload;
}

async function keepDownload(tab: Tab, download: Download, keep: DownloadKeep): Promise<TabReply> {
  // the path rejects for a download that failed or was kept in
  const arrived = await toSettledResult(download.path());

  if (arrived.status === 'rejected') {
    const refusal = tab.gate.takeRefusal(tab.frameID);

    return buildStop(refusal ?? 'failed', { mayHaveActed: true });
  }

  try {
    const arrivedFile = await stat(arrived.value);

    if (arrivedFile.size > keep.maxBytes) {
      return buildStop('too-large', { mayHaveActed: true });
    }

    const bytes = await readFile(arrived.value);
    const path = await keep.writeDownload(buildDownloadName(download.suggestedFilename()), bytes);
    const page = await readPage(tab, false);

    return page === null
      ? buildStop('gone', { mayHaveActed: true })
      : { kind: 'downloaded', path, bytes: bytes.byteLength, page };
  } finally {
    await toSettledResult(download.delete());
  }
}

// One plain file name out of the site's own, so it names no other folder and no hidden file.
export function buildDownloadName(suggested: string): string {
  const name = suggested
    .replaceAll(/[\\/\p{Cc}]/gu, '_')
    .replace(/^\.+/u, '')
    .trim();

  return name === '' ? 'download' : name.slice(-150);
}
