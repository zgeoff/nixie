import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { GuestFrame } from '@heynixie/wire/guest';
import type { TurnState } from './turn-state';

type StreamEventMessage = Extract<SDKMessage, { type: 'stream_event' }>;

type ToolUseFrame = Extract<GuestFrame, { type: 'tool_use' }>;

// Returns the frame that tells the host which response a main-chain tool use came in. The CLI
// streams the block's start before it runs the call.
export function trackStreaming(message: StreamEventMessage, state: TurnState): ToolUseFrame | null {
  if (message.parent_tool_use_id !== null) {
    return null;
  }

  const event = message.event;

  if (event.type === 'message_start') {
    state.isStreaming = true;
    state.hasToolUse = false;
    state.responseID = event.message.id;
  } else if (event.type === 'message_stop') {
    state.isStreaming = false;
  } else if (event.type === 'content_block_start' && event.content_block.type === 'tool_use') {
    state.hasToolUse = true;

    return state.responseID === null
      ? null
      : { type: 'tool_use', responseID: state.responseID, toolUseID: event.content_block.id };
  }

  return null;
}
