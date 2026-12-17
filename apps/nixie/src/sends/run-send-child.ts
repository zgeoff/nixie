// The heavy test runs this as nixie's process. `act` starts, posts one note, and holds until the
// test kills it. `resume` starts, lets the kernel settle what is due, stops, and prints the send.
import { z } from 'zod';
import { readSendState, startSendHost } from './start-send-host.ts';

const settleCheckMs = 20;

// Well inside the heavy lane's limit, so a send that never settles fails with its state.
const settleLimitMs = 20_000;

const [mode = '', dataPath = '', serviceURL = '', atText = '0', retryText = '{}', probeText = ''] =
  process.argv.slice(2);

const retryJSON: unknown = JSON.parse(retryText);

const retry = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('never') }),
    z.object({ kind: z.literal('repeatable') }),
    z.object({ kind: z.literal('with-key'), windowMs: z.int() }),
  ])
  .parse(retryJSON);

const atMs = Number(atText);

const started = await startSendHost({
  dataPath,
  serviceURL,
  atMs,
  retry,
  hasProbe: probeText === 'probe',
  fetch,
});

if (mode === 'act') {
  const result = await started.post('north');

  console.log(JSON.stringify({ kind: result.kind }));

  await new Promise(() => {});
}

if (mode === 'resume') {
  const deadlineMs = Date.now() + settleLimitMs;

  let state = await readSendState(started.store);

  // The send is settled for now once nothing is running and nothing is due at this time.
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

    state = await readSendState(started.store);
  }

  await started.host.stop();

  console.log(JSON.stringify(state));
}
