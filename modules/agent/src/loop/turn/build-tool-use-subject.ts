import { AGENT_TOOL_USE_TYPE } from '../../constants.ts';

// One tool use of an answer. A provider may number its tool uses afresh in each answer, so the
// answer's own request names it too.
export function buildToolUseSubject(requestID: string, toolUseID: string) {
  return { type: AGENT_TOOL_USE_TYPE, id: `${requestID}/${toolUseID}` } as const;
}
