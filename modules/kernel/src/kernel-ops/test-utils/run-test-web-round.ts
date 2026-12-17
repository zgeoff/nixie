import invariant from 'tiny-invariant';
import type { UntypedCapability } from '../../types.ts';

export interface WebRound {
  // How many envelopes the client took as a change, each of which makes a web client read again.
  readonly invalidations: number;
  readonly cursor: number;
}

// One round of a synthetic web client: it reads activity and the open questions, then follows the
// log from its cursor to the end of its last read, and counts each envelope it does not drop as
// routine.
export async function runTestWebRound(
  capability: UntypedCapability,
  cursor: number,
): Promise<WebRound> {
  await capability.actUnchecked('kernel.activity', {});

  const read = await capability.actUnchecked('kernel.questions', { state: 'open' });

  invariant('actionID' in read, `the client's read is recorded, got ${read.kind}`);

  const controller = new AbortController();

  let invalidations = 0;
  let last = cursor;

  for await (const envelope of capability.follow(cursor, controller.signal)) {
    last = envelope.seq;

    if (envelope.clear['routine'] !== true) {
      invalidations += 1;
    }

    if (envelope.subject.id === read.actionID && envelope.kind === 'kernel.action-settled') {
      controller.abort();
    }
  }

  return { invalidations, cursor: last };
}
