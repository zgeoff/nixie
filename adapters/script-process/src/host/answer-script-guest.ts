import type { Clock } from '@zgeoff/std';
import { WORK_WAIT_MS } from '../constants.ts';
import { parseWorkRequest } from '../protocol/parse-work-request.ts';
import type { JobBoard } from './create-job-board.ts';

// Answers one request of the program: takes what came of its last job, and holds the request until there
// is another. 204 asks the program to ask again, and 410 tells a program that another took its place.
export async function answerScriptGuest(
  board: JobBoard,
  clock: Clock,
  request: Request,
): Promise<Response> {
  const text = await request.text();

  const asked = parseWorkRequest(text);

  if (asked === null) {
    return new Response(null, { status: 400 });
  }

  if (!board.isOpen(asked.opening)) {
    return new Response(null, { status: 410 });
  }

  if (asked.done !== null) {
    board.end(asked.opening, asked.done);
  }

  const over = new AbortController();

  const signal = AbortSignal.any([request.signal, over.signal]);

  const waitOut = async (): Promise<void> => {
    await clock.sleep(WORK_WAIT_MS, signal);

    over.abort();
  };

  void waitOut();

  const job = await board.take(asked.opening, signal);

  over.abort();

  if (job !== null) {
    return Response.json(job);
  }

  return new Response(null, { status: board.isOpen(asked.opening) ? 204 : 410 });
}
