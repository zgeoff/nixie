import type { ActionConnector } from '@heynixie/connectors/connector';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { createSlot } from '../feature/create-slot';

interface ToolActions {
  readonly tools: readonly ToolDefinition[];
  readonly connectors: ReadonlyMap<string, ActionConnector>;
}

export const toolActions = {
  callTools: createSlot<ToolDefinition>(),
  ringTools: createSlot<ToolDefinition>(),
  computer: createSlot<ToolActions>(),
  communications: createSlot<ToolActions>(),
};
