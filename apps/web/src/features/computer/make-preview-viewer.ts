import { toSettledResult } from '@zgeoff/std';
import type { ScreenViewer, StartViewer } from './types.ts';

// Until the viewer answers, the screen sends only the RFB greeting.
export function makePreviewViewer(readViewer: () => Promise<StartViewer>): StartViewer {
  return (target, events) => {
    let viewer: ScreenViewer | null = null;
    let stopped = false;
    const greeting: Uint8Array[] = [];

    const start = async () => {
      const loaded = await toSettledResult(readViewer());

      if (stopped) {
        return;
      }

      if (loaded.status === 'rejected') {
        events.onBroken();

        return;
      }

      viewer = loaded.value(target, {
        send: (bytes) => {
          if (!stopped) {
            events.send(bytes);
          }
        },
        onShown: () => {
          if (!stopped) {
            events.onShown();
          }
        },
        onBroken: () => {
          if (!stopped) {
            events.onBroken();
          }
        },
        onCopy: () => {},
      });

      for (const bytes of greeting.splice(0)) {
        viewer.receive(bytes);
      }
    };

    void start();

    return {
      setInput: () => {},
      paste: () => {},
      stop: () => {
        stopped = true;
        viewer?.stop();
      },
      receive: (bytes) => {
        if (viewer === null) {
          greeting.push(bytes);
        } else {
          viewer.receive(bytes);
        }
      },
    };
  };
}
