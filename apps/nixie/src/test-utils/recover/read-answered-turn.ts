import type { NixieClient } from '@heynixie/contract';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';

const ANSWER_WAIT_MS = 10_000;

export interface AnsweredTurn {
  // every message of the conversation, the forgotten ones as null
  readonly texts: readonly (string | null)[];

  // how each tool use of the conversation ended, such as done or unknown
  readonly toolUses: readonly unknown[];
}

// Waits until the conversation holds more than the one message the test posted, then reads it whole.
export async function readAnsweredTurn(you: NixieClient): Promise<AnsweredTurn> {
  const texts = await waitFor(
    async () => {
      const read = await you.act('conversation.read', {});

      invariant(read.kind === 'done' && read.value.length > 1, JSON.stringify(read));

      return read.value.map((message) => (message.state === 'present' ? message.text : null));
    },
    { timeoutMs: ANSWER_WAIT_MS, label: 'an answer', intervalMs: 250 },
  );

  const transcript = await you.act('agent.transcript', { threadID: 'conversation' });

  invariant(transcript.kind === 'done', 'nixie read no transcript');

  return {
    texts,
    toolUses: transcript.value
      .filter((entry) => entry.kind === 'tool-use-ended')
      .map((entry) => entry.detail['outcome']),
  };
}
