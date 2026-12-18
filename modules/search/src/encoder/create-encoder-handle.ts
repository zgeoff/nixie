import { match } from 'ts-pattern';
import { OPEN_RETRY_FIRST_MS, OPEN_RETRY_MAX_MS } from '../constants.ts';
import type { Encoder, EncoderSession, SearchFailure } from '../types.ts';

type EncoderState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'opening'; readonly attempts: number }
  | { readonly kind: 'ready'; readonly session: EncoderSession }

  // retryAtMs is null until the first round after the failure, so a slow failing load still waits.
  | { readonly kind: 'failed'; readonly attempts: number; readonly retryAtMs: number | null }
  | { readonly kind: 'closed' };

type EncoderReadiness = 'ready' | 'loading' | 'failed';

export interface EncoderHandle {
  // Starts an open when none runs and any retry is due, and never waits for it.
  readonly startOpenIfDue: (atMs: number) => void;
  readonly toSession: () => EncoderSession | null;

  // An open that retries after a failure reads as failed, so a search states the encoder's limit.
  readonly toReadiness: () => EncoderReadiness;
  readonly close: () => Promise<void>;
}

// Opens the encoder in the background, so start and every query run while the model loads, and a
// broken model never stops start. A failed open waits longer each time before the next.
export function createEncoderHandle(
  encoder: Encoder,
  report: (failure: SearchFailure) => void,
): EncoderHandle {
  const controller = new AbortController();

  let state: EncoderState = { kind: 'idle' };

  // The open runs in the background, so state may have changed by the time it settles.
  const isClosed = () => state.kind === 'closed';

  const runOpen = async (attempts: number) => {
    state = { kind: 'opening', attempts };

    try {
      const session = await encoder.open(controller.signal);

      if (isClosed()) {
        await session.close();

        return;
      }

      state = { kind: 'ready', session };
    } catch (error) {
      if (isClosed()) {
        return;
      }

      state = { kind: 'failed', attempts: attempts + 1, retryAtMs: null };

      report({ kind: 'encoder-open', attempts: attempts + 1, detail: String(error) });
    }
  };

  return {
    startOpenIfDue: (atMs) => {
      match(state)
        .with({ kind: 'idle' }, () => {
          void runOpen(0);
        })
        .with({ kind: 'failed', retryAtMs: null }, (failed) => {
          state = { ...failed, retryAtMs: atMs + pickRetryDelayMs(failed.attempts) };
        })
        .with({ kind: 'failed' }, (failed) => {
          if (failed.retryAtMs !== null && atMs >= failed.retryAtMs) {
            void runOpen(failed.attempts);
          }
        })
        .with({ kind: 'opening' }, { kind: 'ready' }, { kind: 'closed' }, () => {})
        .exhaustive();
    },
    toSession: () => (state.kind === 'ready' ? state.session : null),
    toReadiness: () =>
      match(state)
        .with({ kind: 'ready' }, () => 'ready' as const)
        .with({ kind: 'failed' }, () => 'failed' as const)
        .with({ kind: 'opening' }, (opening) => (opening.attempts > 0 ? 'failed' : 'loading'))
        .with({ kind: 'idle' }, { kind: 'closed' }, () => 'loading' as const)
        .exhaustive(),
    close: async () => {
      const session = state.kind === 'ready' ? state.session : null;

      state = { kind: 'closed' };

      controller.abort();

      await session?.close();
    },
  };
}

export function pickRetryDelayMs(attempts: number): number {
  return Math.min(OPEN_RETRY_MAX_MS, OPEN_RETRY_FIRST_MS * 2 ** (attempts - 1));
}
