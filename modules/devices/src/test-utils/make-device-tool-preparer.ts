import type { JSONObject } from '@heynixie/log/records';
import type { ToolDefinition, ToolResolveContext } from '@heynixie/tools/definition';
import { buildDeviceTools } from '../tool/build-device-tools';
import type { DeviceToolOptions } from '../tool/device-tool-options';

// Reads what a device tool reads about a call before the decision point asks, as the turn does:
// the destinations the call would be approved for, or the refusal that ends it.
export function makeDeviceToolPreparer(options: DeviceToolOptions) {
  const tools = buildDeviceTools(options);

  const context: ToolResolveContext = {
    run: {
      runID: 'run-1',
      thread: 'conversation',
      tools: tools.map((tool) => tool.name),
      model: { model: 'model-a', profile: 'chat-direct' },
    },
  };

  return (tool: string, input: JSONObject) => {
    const definition = findTool(tools, tool);
    const prepare = definition.prepare;

    if (prepare === undefined) {
      throw new Error(`${tool} reads nothing before its call`);
    }

    if (!definition.resolveInput) {
      return prepare(structuredClone(input), context);
    }

    return definition.resolveInput(input, context).then((resolved) => {
      if (resolved.status === 'error') {
        throw new Error(resolved.message);
      }

      return prepare(resolved.input, context);
    });
  };
}

function findTool(tools: readonly ToolDefinition[], name: string): ToolDefinition {
  const found = tools.find((tool) => tool.name === name);

  if (found === undefined) {
    throw new Error(`no device tool is named ${name}`);
  }

  return found;
}
