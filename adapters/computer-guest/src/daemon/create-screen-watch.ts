import { isInputMessage } from '../vnc/is-input-message.ts';
import type { VNCLink, VNCLinkEvents } from '../vnc/types.ts';

export interface ScreenWatch {
  // opens the connection's look at the screen, unless it has one
  readonly open: () => Promise<void>;
  readonly write: (bytes: Uint8Array) => void;

  // drops the input that waits, and releases the keys and buttons held pressed
  readonly flush: () => void;
  readonly close: () => void;
}

export interface ScreenWatchOptions {
  readonly openScreen: (events: VNCLinkEvents) => Promise<VNCLink>;
  readonly onBytes: (bytes: Uint8Array) => void;

  // the screen ended by itself, or never opened
  readonly onEnd: () => void;
}

interface OpenWatch {
  link: VNCLink | null;
  readonly pending: Uint8Array[];
}

// One connection's look at the screen.
export function createScreenWatch(options: ScreenWatchOptions): ScreenWatch {
  const state: { watch: OpenWatch | null } = { watch: null };

  const end = (watch: OpenWatch): void => {
    if (state.watch === watch) {
      state.watch = null;

      options.onEnd();
    }
  };

  return {
    open: async () => {
      if (state.watch !== null) {
        return;
      }

      const watch: OpenWatch = { link: null, pending: [] };

      state.watch = watch;

      try {
        const link = await options.openScreen({
          onData: (bytes) => {
            if (state.watch === watch) {
              sendChunks(bytes, options.onBytes);
            }
          },
          onClose: () => {
            end(watch);
          },
        });

        if (state.watch !== watch) {
          link.end();

          return;
        }

        watch.link = link;

        for (const bytes of watch.pending.splice(0)) {
          link.write(bytes);
        }
      } catch {
        end(watch);
      }
    },
    write: (bytes) => {
      const watch = state.watch;

      if (watch?.link === null) {
        watch.pending.push(bytes);
      } else {
        watch?.link.write(bytes);
      }
    },
    flush: () => {
      const watch = state.watch;

      watch?.pending.splice(0, watch.pending.length, ...watch.pending.filter(isNoInput));
      watch?.link?.flush();
    },
    close: () => {
      const watch = state.watch;

      state.watch = null;
      watch?.link?.flush();
      watch?.link?.end();
    },
  };
}

// The most bytes of the screen in one frame, so that a reply never waits long behind them.
const MAX_SCREEN_BYTES = 64 * 1024;

function sendChunks(bytes: Uint8Array, send: (bytes: Uint8Array) => void): void {
  for (let start = 0; start < bytes.byteLength; start += MAX_SCREEN_BYTES) {
    send(bytes.subarray(start, start + MAX_SCREEN_BYTES));
  }
}

function isNoInput(bytes: Uint8Array): boolean {
  return !isInputMessage(bytes);
}
