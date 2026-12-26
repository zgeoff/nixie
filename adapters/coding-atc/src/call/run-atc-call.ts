import { SendRefusedError } from '@heynixie/kernel';
import type { Reply } from '../types.ts';
import { pickATCFailure } from './pick-atc-failure.ts';
import type { ThrownCall } from './pick-atc-failure.ts';

// Runs one call of the gateway. A call that throws becomes a reply, so a gateway that refuses never
// reads as an empty answer. What nixie's own network refused goes on as it is, with its own words.
export async function runATCCall<Value>(
  operation: () => Promise<Value>,
  call: ThrownCall,
): Promise<Reply<Value>> {
  try {
    const value = await operation();

    return { kind: 'ok', value };
  } catch (error) {
    if (error instanceof SendRefusedError) {
      throw error;
    }

    return pickATCFailure(error, call);
  }
}
