import type { Operation, OperationContext } from '../types.ts';
import { toMessage } from './to-message.ts';

type Invoked = { ok: true; value: unknown } | { ok: false; reason: string };

// Runs a handler on parsed input and checks its result against the output schema.
export async function invokeOperation(
  operation: Operation,
  input: unknown,
  ctx: OperationContext,
): Promise<Invoked> {
  try {
    const value = await operation.run(input, ctx);

    const parsed = operation.output.safeParse(value);

    return parsed.success
      ? { ok: true, value: parsed.data }
      : { ok: false, reason: 'handler returned an invalid result' };
  } catch (error) {
    return { ok: false, reason: `handler failed: ${toMessage(error)}` };
  }
}
