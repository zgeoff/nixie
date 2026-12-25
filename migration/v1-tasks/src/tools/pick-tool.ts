import type { TaskTool, ToolOptions } from '../types';
import { toBareName } from './to-bare-name';
import { toToolName } from './to-tool-name';

// The v2 tool that matches a v1 name once v1's SDK prefix and dots are gone, or null for none.
export function pickTool(v1Name: string, options: ToolOptions): TaskTool | null {
  const name = options.toolRenames[toBareName(v1Name)] ?? toToolName(v1Name);

  return options.taskTools?.find((tool) => tool.name === name) ?? null;
}
