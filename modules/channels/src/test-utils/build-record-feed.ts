import type { NoticeRecord } from '../notifier/pick-trigger';

// A feed that the test writes records into, in place of the log's follower.
export function buildRecordFeed() {
  const queue: NoticeRecord[] = [];
  const waiting: { wake: (() => void) | null } = { wake: null };
  const handled = { count: 0 };

  const waitForRecord = (signal: AbortSignal): Promise<void> =>
    new Promise<void>((resolve) => {
      waiting.wake = resolve;

      signal.addEventListener('abort', () => {
        resolve();
      });
    });

  return {
    write: (record: NoticeRecord): void => {
      queue.push(record);
      waiting.wake?.();
    },

    // how many records the follower has taken and finished with
    readHandledCount: (): number => handled.count,
    follow: async function* follow(signal: AbortSignal): AsyncGenerator<NoticeRecord> {
      while (!signal.aborted) {
        const next = queue.shift();

        if (next === undefined) {
          await waitForRecord(signal);
        } else {
          yield next;
          handled.count += 1;
        }
      }
    },
  };
}
