import type { ToolDefinition, ToolSchema, TypedToolDefinition } from '../types';
import { buildInvalidInputOutcome } from './build-invalid-input-outcome';

// Declares a tool like `defineTool` does, for a tool whose `resolveInput` changes the shape of the
// input before the run, such as one that swaps a name for an ID. The `run` takes the input that
// `runInput` parses, which states the shape that `resolveInput` returns.
export function defineResolvedTool<
  TInput extends ToolSchema,
  TOutput extends ToolSchema,
  TRunInput extends ToolSchema,
>(
  definition: TypedToolDefinition<TInput, TOutput, TRunInput> & { runInput: TRunInput },
): ToolDefinition {
  const { runInput, ...fields } = definition;

  return {
    ...fields,
    run: (call, context) => {
      const parsed = runInput.safeParse(call.input);

      return parsed.success
        ? definition.run({ ...call, input: parsed.data }, context)
        : Promise.resolve(buildInvalidInputOutcome(runInput, parsed.error.issues, call.input));
    },
  };
}
