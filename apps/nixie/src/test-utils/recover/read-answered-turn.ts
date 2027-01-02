import type { NixieClient } from '@heynixie/contract';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { readTestMessages } from '../read-test-messages.ts';
import { readTestTranscript } from '../read-test-transcript.ts';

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
      const read = await readTestMessages(you);

      invariant(read.kind === 'done' && read.value.length > 1, JSON.stringify(read));

      return read.value.map((message) => message.text);
    },
    { timeoutMs: ANSWER_WAIT_MS, label: 'an answer', intervalMs: 250 },
  );

  const transcript = await readTestTranscript(you);

  invariant(transcript.kind === 'done', 'nixie read no transcript');

  return {
    texts,
    toolUses: transcript.value
      .filter((entry) => entry.kind === 'tool-use-ended')
      .map((entry) => entry.detail['outcome']),
  };
}
