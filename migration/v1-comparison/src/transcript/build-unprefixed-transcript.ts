import type { Transcript, TranscriptBlock, TranscriptMessage } from '../types.ts';
import { stripSDKPrefix } from './strip-sdk-prefix.ts';

// Copies the transcript with the SDK prefix dropped from each tool's name, each call's name and the
// name each result carries.
export function buildUnprefixedTranscript(transcript: Transcript): Transcript {
  return {
    steps: transcript.steps,
    requests: transcript.requests.map((request) => ({
      ...request,
      tools: request.tools.map((tool) => ({ ...tool, name: stripSDKPrefix(tool.name) })),
      messages: request.messages.map(buildUnprefixedMessage),
    })),
  };
}

function buildUnprefixedMessage(message: TranscriptMessage): TranscriptMessage {
  const blocks = message.blocks.map(buildUnprefixedBlock);

  return message.role === 'result'
    ? { ...message, name: stripSDKPrefix(message.name), blocks }
    : { ...message, blocks };
}

function buildUnprefixedBlock(block: TranscriptBlock): TranscriptBlock {
  return block.kind === 'call' ? { ...block, name: stripSDKPrefix(block.name) } : block;
}
