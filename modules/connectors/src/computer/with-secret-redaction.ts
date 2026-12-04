import type { JSONObject } from '@heynixie/log/records';
import type { ToolDefinition, ToolOutcome } from '@heynixie/tools/definition';
import type { ComputerToolOptions } from './computer-tool-options';

// The result with each stored secret in its text replaced by dots, or the result itself while no
// guard is bound
export function redactComputerResult(
  options: Pick<ComputerToolOptions, 'readGuard'>,
  result: JSONObject,
): Promise<JSONObject> {
  return options.readGuard === undefined
    ? Promise.resolve(result)
    : options.readGuard().redactResult(result);
}

// Passes the outcome of a direct tool through the guard before it reaches the model
export function withSecretRedaction(
  options: Pick<ComputerToolOptions, 'readGuard'>,
  tool: ToolDefinition,
): ToolDefinition {
  return {
    ...tool,
    run: async (call, context) => {
      const outcome = await tool.run(call, context);

      return redactOutcome(options, outcome);
    },
  };
}

async function redactOutcome(
  options: Pick<ComputerToolOptions, 'readGuard'>,
  outcome: ToolOutcome,
): Promise<ToolOutcome> {
  if (outcome.status === 'ok') {
    return { ...outcome, result: await redactComputerResult(options, outcome.result) };
  }

  const redacted = await redactComputerResult(options, { message: outcome.message });

  return { ...outcome, message: pickText(redacted['message']) };
}

// The value when it is a string, otherwise an empty string
export function pickText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
