import type { ScriptedModelRequest } from '@heynixie/testing';
import { collectOfferedToolNames } from './collect-offered-tool-names';

// Whether a model request is the conversation's own turn, which alone is offered the tool that
// starts a task, loaded or deferred. A call's turn, and a task's, are not.
export function isConversationTurn(body: NonNullable<ScriptedModelRequest['body']>): boolean {
  return collectOfferedToolNames(body).includes('mcp__nixie__task_start');
}
