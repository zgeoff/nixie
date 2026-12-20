// nixie's process in the heavy test. `act` and `answer` post or fill in a code, then hold for the
// kill. `post` and `resume` print the send once it settles. `repeat` starts, posts again under the
// one key every post uses once the send settles, and prints the send with what the repeat answered.
import { z } from 'zod';
import { readSendState, startSendHost } from './start-send-host.ts';
import type { StartedSendHost } from './start-send-host.ts';

const settleCheckMs = 20;

// Inside the heavy lane's limit, so a send that never settles fails with its state.
const settleLimitMs = 3000;

const [
  mode = '',
  dataPath = '',
  serviceURL = '',
  atText = '0',
  retryText = '{}',
  probeText = '',
  holdText = 'none',
] = process.argv.slice(2);

const retryJSON: unknown = JSON.parse(retryText);

const retry = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('never') }),
    z.object({ kind: z.literal('repeatable') }),
    z.object({ kind: z.literal('with-key'), windowMs: z.int() }),
  ])
  .parse(retryJSON);

const hold = z.enum(['none', 'before', 'after']).parse(holdText);
const atMs = Number(atText);

const started = await startSendHost({
  dataPath,
  serviceURL,
  atMs,
  retry,
  hasProbe: probeText === 'probe',
  hold,
  fetch,
});

if (mode === 'act') {
  const result = await started.post('north');

  console.log(JSON.stringify({ kind: result.kind }));

  await new Promise(() => {});
}

if (mode === 'post') {
  await started.post('north');

  await writeSettled(started);
}

if (mode === 'answer') {
  const result = await started.answerAsk('4521');

  console.log(JSON.stringify({ kind: result.kind }));

  await new Promise(() => {});
}

if (mode === 'resume') {
  await writeSettled(started);
}

// Pauses nixie, posts, then holds for the kill.
if (mode === 'paused-act') {
  await started.pause();

  const result = await started.post('north');

  console.log(JSON.stringify({ kind: result.kind }));

  await new Promise(() => {});
}

// Tells the service it is about to resume, resumes, and prints the send once it settles.
if (mode === 'unpause') {
  await fetch(new URL('/holds/resuming', serviceURL), { method: 'POST' });

  await started.resume();

  await writeSettled(started);
}

// Posts, pauses once the attempt is under way, tells the service, and prints the send once it
// settles.
if (mode === 'pause-mid') {
  await started.post('north');

  await waitForAttempt(started);

  await started.pause();

  await fetch(new URL('/holds/paused', serviceURL), { method: 'POST' });
  await writeSettled(started);
}

// Waits until the send's attempt is under way.
async function waitForAttempt(host: StartedSendHost): Promise<void> {
  const deadlineMs = Date.now() + settleLimitMs;

  let state = await readSendState(host.store);

  while (state.send.state !== 'attempting') {
    if (Date.now() > deadlineMs) {
      throw new Error(`the send never began within ${settleLimitMs} ms: ${JSON.stringify(state)}`);
    }

    await Bun.sleep(settleCheckMs);

    state = await readSendState(host.store);
  }
}

if (mode === 'repeat') {
  await writeSettled(started, () => started.post('north'));
}

// Waits until the send is settled for now, when nothing is running and nothing is due at this
// time, posts again when asked to, then stops the host and prints the send with what the repeat
// answered.
async function writeSettled(
  host: StartedSendHost,
  repeat?: () => Promise<{ readonly kind: string }>,
): Promise<void> {
  const deadlineMs = Date.now() + settleLimitMs;

  let state = await readSendState(host.store);

  while (
    state.send.state === 'attempting' ||
    (['queued', 'unknown'].includes(state.send.state) &&
      state.send.next_attempt_at_ms !== null &&
      state.send.next_attempt_at_ms <= atMs)
  ) {
    if (Date.now() > deadlineMs) {
      throw new Error(
        `the send did not settle within ${settleLimitMs} ms: ${JSON.stringify(state)}`,
      );
    }

    await Bun.sleep(settleCheckMs);

    state = await readSendState(host.store);
  }

  const repeated = repeat === undefined ? {} : { repeat: await repeat() };

  await host.host.stop();

  console.log(JSON.stringify({ ...state, ...repeated }));
}
