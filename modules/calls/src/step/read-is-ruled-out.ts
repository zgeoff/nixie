import { isRuledOut } from './is-ruled-out.ts';
import type { CallStep } from './types.ts';

// Whether a rule keeps the call from the speech service by now. The network asks the rules before it
// opens a connection, and this one is called off already, so nothing goes out.
export async function readIsRuledOut(
  step: Pick<CallStep, 'network'>,
  origin: string,
): Promise<boolean> {
  try {
    const socket = await step.network.connect(origin.replace(/^http/u, 'ws'), {
      signal: AbortSignal.abort(),
    });

    await socket[Symbol.asyncDispose]();

    return false;
  } catch (error) {
    return isRuledOut(error);
  }
}
