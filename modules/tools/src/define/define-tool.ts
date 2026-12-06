import type { z } from 'zod';
import type { ToolDefinition, ToolSchema, TypedToolDefinition } from '../types';
import { buildInvalidInputOutcome } from './build-invalid-input-outcome';

// Declares a tool whose input and result are Zod schemas. Only `run` takes the parsed input; the
// hooks, the decision and the action hash read the input as resolveInput left it, unparsed.
export function defineTool<TInput extends ToolSchema, TOutput extends ToolSchema>(
  definition: Omit<TypedToolDefinition<TInput, TOutput>, 'runInput'>,
): ToolDefinition {
  // The registry's parse of an input object waits here for the run of that call, which takes it
  // once. Any other input, such as one resolveInput rewrote or the queue read back, is parsed anew.
  const checked = new WeakMap<object, z.ZodSafeParseResult<z.output<TInput>>>();

  const parseRawInput = (value: unknown): z.ZodSafeParseResult<z.output<TInput>> => {
    const parsed = definition.input.safeParse(value);

    if (typeof value === 'object' && value !== null) {
      checked.set(value, parsed);
    }

    return parsed;
  };

  const takeParsedInput = (value: object): z.ZodSafeParseResult<z.output<TInput>> => {
    const parsed = checked.get(value) ?? definition.input.safeParse(value);

    checked.delete(value);

    return parsed;
  };

  return {
    ...definition,
    parseRawInput,
    run: (call, context) => {
      const parsed = takeParsedInput(call.input);

      return parsed.success
        ? definition.run({ ...call, input: parsed.data }, context)
        : Promise.resolve(
            buildInvalidInputOutcome(definition.input, parsed.error.issues, call.input),
          );
    },
  };
}
