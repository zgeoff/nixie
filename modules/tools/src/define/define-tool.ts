import type { z } from 'zod';
import type { ToolDefinition, ToolSchema, TypedToolDefinition } from '../types';
import { buildInvalidInputOutcome } from './build-invalid-input-outcome';

// Declares a tool whose input and result are Zod schemas. Only `run` takes the parsed input; the
// hooks, the decision and the action hash read the input as resolveInput left it, unparsed.
export function defineTool<TInput extends ToolSchema, TOutput extends ToolSchema>(
  definition: Omit<TypedToolDefinition<TInput, TOutput>, 'runInput'>,
): ToolDefinition {
  // An input that resolveInput rewrote, or that comes back from the queue, is a new object, so it
  // is parsed again.
  const parses = new WeakMap<object, z.ZodSafeParseResult<z.output<TInput>>>();

  const parseRawInput = (value: unknown): z.ZodSafeParseResult<z.output<TInput>> => {
    if (typeof value !== 'object' || value === null) {
      return definition.input.safeParse(value);
    }

    const parsed = parses.get(value) ?? definition.input.safeParse(value);

    parses.set(value, parsed);

    return parsed;
  };

  return {
    ...definition,
    parseRawInput,
    run: (call, context) => {
      const parsed = parseRawInput(call.input);

      return parsed.success
        ? definition.run({ ...call, input: parsed.data }, context)
        : Promise.resolve(
            buildInvalidInputOutcome(definition.input, parsed.error.issues, call.input),
          );
    },
  };
}
