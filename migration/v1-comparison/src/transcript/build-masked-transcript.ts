import { match } from 'ts-pattern';
import type { Transcript, TranscriptBlock, TranscriptMessage } from '../types.ts';

// Copies the transcript with mask applied to every piece of text it holds, the text inside a
// call's input and a tool's input schema included, so two runs of one conversation compare equal.
export function buildMaskedTranscript(
  transcript: Transcript,
  mask: (text: string) => string,
): Transcript {
  return {
    steps: transcript.steps,
    requests: transcript.requests.map((request) => ({
      thread: request.thread,
      system: mask(request.system),
      tools: request.tools.map((tool) => ({
        name: tool.name,
        description: mask(tool.description),
        inputSchema: buildMaskedValue(tool.inputSchema, mask),
      })),
      messages: request.messages.map((message) => buildMaskedMessage(message, mask)),
    })),
  };
}

function buildMaskedValue(value: unknown, mask: (text: string) => string): unknown {
  if (typeof value === 'string') {
    return mask(value);
  }

  if (Array.isArray(value)) {
    return value.map((item: unknown) => buildMaskedValue(item, mask));
  }

  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, buildMaskedValue(item, mask)]),
    );
  }

  return value;
}

function buildMaskedMessage(
  message: TranscriptMessage,
  mask: (text: string) => string,
): TranscriptMessage {
  return { ...message, blocks: message.blocks.map((block) => buildMaskedBlock(block, mask)) };
}

function buildMaskedBlock(block: TranscriptBlock, mask: (text: string) => string): TranscriptBlock {
  return match(block)
    .with({ kind: 'image' }, (image): TranscriptBlock => image)
    .with({ kind: 'call' }, (call): TranscriptBlock => ({
      ...call,
      input: buildMaskedValue(call.input, mask),
    }))
    .with({ kind: 'text' }, (text): TranscriptBlock => ({ ...text, text: mask(text.text) }))
    .with({ kind: 'reasoning' }, (reasoning): TranscriptBlock => ({
      ...reasoning,
      text: mask(reasoning.text),
    }))
    .exhaustive();
}
