import type { ToolDefinition, ToolSchema, TypedToolDefinition } from '../types';
import { buildInvalidInputOutcome } from './build-invalid-input-outcome';

// Declares a tool whose input and result are Zod schemas. The tool's `run` takes the input that the
// `input` schema parsed, so it needs no parse of its own. Everything else that reads the call, such
// as the decision and the action hash, reads the input as the model sent it.
export function defineTool<TInput extends ToolSchema, TOutput extends ToolSchema>(
  definition: Omit<TypedToolDefinition<TInput, TOutput>, 'runInput'>,
): ToolDefinition {
  return {
    ...definition,
    run: (call, context) => {
      const parsed = definition.input.safeParse(call.input);

      return parsed.success
        ? definition.run({ ...call, input: parsed.data }, context)
        : Promise.resolve(buildInvalidInputOutcome(definition.input, call.input));
    },
  };
}
