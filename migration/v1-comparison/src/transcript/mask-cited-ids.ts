import { match } from 'ts-pattern';
import type {
  Transcript,
  TranscriptBlock,
  TranscriptMessage,
  TranscriptRequest,
} from '../types.ts';

// v2 draws its short IDs in an order that differs between machines, so each record that a call
// cites in its `sourceIDs` list reads as one placeholder.
export function maskCitedIDs(transcript: Transcript): Transcript {
  return { steps: transcript.steps, requests: transcript.requests.map(maskRequest) };
}

function maskRequest(request: TranscriptRequest): TranscriptRequest {
  return { ...request, messages: request.messages.map(maskMessage) };
}

function maskMessage(message: TranscriptMessage): TranscriptMessage {
  return { ...message, blocks: message.blocks.map(maskBlock) };
}

function maskBlock(block: TranscriptBlock): TranscriptBlock {
  return match(block)
    .with({ kind: 'call' }, (call): TranscriptBlock => ({ ...call, input: maskInput(call.input) }))
    .otherwise(() => block);
}

function maskInput(input: unknown): unknown {
  if (!isCitingInput(input)) {
    return input;
  }

  return { ...input, sourceIDs: input.sourceIDs.map(() => '<id>') };
}

interface CitingInput {
  readonly sourceIDs: readonly unknown[];
}

function isCitingInput(input: unknown): input is CitingInput {
  return (
    typeof input === 'object' &&
    input !== null &&
    'sourceIDs' in input &&
    Array.isArray(input.sourceIDs)
  );
}
