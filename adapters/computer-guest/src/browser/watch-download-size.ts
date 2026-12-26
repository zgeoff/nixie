import { toSettledResult } from '@zgeoff/std';
import type { CDPSession, Frame } from 'playwright-core';
import type { Tab } from './types.ts';

export interface DownloadSize {
  // resolves once a download of the tab has brought more than the limit, or says that it will
  readonly passed: Promise<'too-large'>;
  readonly stop: () => void;
}

interface DownloadProgress {
  readonly receivedBytes: number;
  readonly totalBytes: number;
}

// Watches how much a download of the tab brings while it runs. Chromium tells the page and each
// frame of another site apart, so the control's own frame is watched beside the tab.
export async function watchDownloadSize(
  tab: Tab,
  frame: Frame,
  maxBytes: number,
): Promise<DownloadSize> {
  const passed = Promise.withResolvers<'too-large'>();

  const onProgress = (progress: DownloadProgress): void => {
    if (Math.max(progress.receivedBytes, progress.totalBytes) > maxBytes) {
      passed.resolve('too-large');
    }
  };

  tab.session.on('Page.downloadProgress', onProgress);

  const own = await openFrameSession(tab, frame);

  own?.on('Page.downloadProgress', onProgress);

  return {
    passed: passed.promise,
    stop: () => {
      tab.session.off('Page.downloadProgress', onProgress);
      own?.off('Page.downloadProgress', onProgress);

      // Chromium leaves this unanswered while the frame waits for a site, so nothing waits for it
      if (own !== null) {
        void toSettledResult(own.detach());
      }
    },
  };
}

// Null for a frame of the page's own site, which has no session of its own.
async function openFrameSession(tab: Tab, frame: Frame): Promise<CDPSession | null> {
  try {
    const session = await tab.page.context().newCDPSession(frame);

    await session.send('Page.enable');

    return session;
  } catch {
    return null;
  }
}
