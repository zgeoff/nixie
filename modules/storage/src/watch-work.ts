import { OutsideWaitError } from './outside-wait-error.ts';

// One transaction's life, which every handle of it checks before each statement: the statements in
// flight, whether it has ended, and, for a write, the check armed while none is in flight.
export interface Watch {
  readonly isWatched: boolean;
  inFlight: number;
  isEnded: boolean;
  armed: ReturnType<typeof setImmediate> | null;
  rejectWait: ((error: OutsideWaitError) => void) | null;
  readonly aborts: AbortController;
}

// A read is never watched for waits: its handle is only fenced once it ends.
export function createWatch(isWatched: boolean): Watch {
  return {
    isWatched,
    inFlight: 0,
    isEnded: false,
    armed: null,
    rejectWait: null,
    aborts: new AbortController(),
  };
}

// Races work against the check, so a wait that the check sees rejects at once, and Kysely rolls
// back and frees the writer without waiting for work that may never settle. The transaction ends
// when either settles, before Kysely commits, so the abandoned work can't run another statement.
export async function watchWork<T>(watch: Watch, work: () => Promise<T>): Promise<T> {
  const waited = Promise.withResolvers<never>();

  watch.rejectWait = waited.reject;

  armCheck(watch);

  try {
    return await Promise.race([work(), waited.promise]);
  } finally {
    endWatch(watch);
  }
}

export function endWatch(watch: Watch): void {
  watch.isEnded = true;

  disarmCheck(watch);
}

export function ensureLive(watch: Watch): void {
  if (watch.isEnded) {
    throw new Error('this transaction has ended');
  }
}

// Armed only while no statement is in flight, so a slow statement costs no CPU. A turn of the event
// loop that passes with none in flight means work waits on something else: a statement settles on a
// worker dialect's message, and work's next statement starts in the microtasks before this check.
function armCheck(watch: Watch): void {
  if (!watch.isWatched || watch.isEnded || watch.armed !== null || watch.inFlight > 0) {
    return;
  }

  // A wait that ends before this runs goes unseen, and the write then ends as its work does.
  watch.armed = setImmediate(() => {
    watch.armed = null;

    if (watch.inFlight === 0 && !watch.isEnded) {
      endWatch(watch);

      const error = new OutsideWaitError();

      watch.aborts.abort(error);
      watch.rejectWait?.(error);
    }
  });
}

function disarmCheck(watch: Watch): void {
  if (watch.armed !== null) {
    clearImmediate(watch.armed);

    watch.armed = null;
  }
}

// Runs a statement of a live transaction, counted as in flight until it settles.
export async function runCounted<T>(watch: Watch, run: () => Promise<T>): Promise<T> {
  ensureLive(watch);

  watch.inFlight += 1;

  disarmCheck(watch);

  try {
    return await run();
  } finally {
    watch.inFlight -= 1;

    if (watch.inFlight === 0) {
      armCheck(watch);
    }
  }
}

// Counts each row request as one statement, so a wait between rows is seen, and refuses the next
// row once the transaction has ended. The worker dialect reads a whole result in one request, so
// leaving a stream early holds nothing open on the connection.
export async function* countStream<R>(
  watch: Watch,
  rows: AsyncIterableIterator<R>,
): AsyncIterableIterator<R> {
  try {
    for (;;) {
      const step = await runCounted(watch, () => rows.next());

      if (step.done === true) {
        return;
      }

      yield step.value;
    }
  } finally {
    await rows.return?.();
  }
}
