import type { TabReply } from './build-stop.ts';

// how long an ask that was given up gets to end by itself, less than the daemon gives it
const END_LIMIT_MS = 3000;

// What an ask on a page gives, or its stop when it goes on after its signal aborted, as on a page
// that never yields.
export async function settleByAbort(
  reply: Promise<TabReply>,
  signal: AbortSignal,
  stop: TabReply,
): Promise<TabReply> {
  const late = Promise.withResolvers<TabReply>();
  const wait: { timer?: ReturnType<typeof setTimeout> } = {};

  const startWait = (): void => {
    wait.timer = setTimeout(() => {
      late.resolve(stop);
    }, END_LIMIT_MS);
  };

  if (signal.aborted) {
    startWait();
  } else {
    signal.addEventListener('abort', startWait);
  }

  try {
    return await Promise.race([reply, late.promise]);
  } finally {
    signal.removeEventListener('abort', startWait);

    clearTimeout(wait.timer);
  }
}
