import { codeRunToolName } from '@heynixie/connectors/code';
import type { RunToolOptions } from '@heynixie/sessions/runner';
import type { ServerParts } from '../types';

// The tools a task run gets beside its list: the memory read tools, and the code tool as a skill
// mount when code runs are on.
export function buildRunToolOptions(parts: Pick<ServerParts, 'tools'>): RunToolOptions {
  const toolNames = parts.tools.definitions.map((definition) => definition.name);
  const isCodeOn = toolNames.includes(codeRunToolName);

  return {
    memoryReadTools: parts.tools.taskBounds.memoryTools.read,
    skillMountTools: isCodeOn ? [codeRunToolName] : [],
    skillMountToolsOff: isCodeOn ? [] : [codeRunToolName],
  };
}
