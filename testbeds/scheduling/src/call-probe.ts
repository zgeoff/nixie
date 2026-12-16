import type { InputOf, OutputOf, Running } from '@heynixie/core';
import type { ProbeOperations } from './build-probe-feature.ts';

// Calls one probe operation as the install's owner, and returns its value. Any other result
// throws, because every probe operation is allowed and only a broken test reaches one.
export async function callProbe<Name extends keyof ProbeOperations & string>(
  running: Running<ProbeOperations>,
  operation: Name,
  input: InputOf<ProbeOperations[Name]>,
): Promise<OutputOf<ProbeOperations[Name]>> {
  const owner = running.actors().find((actor) => actor.role === 'owner');

  if (owner === undefined) {
    throw new Error('the test install has no owner');
  }

  const result = await running.client(owner, [operation]).call(operation, input);

  if (result.kind !== 'done') {
    throw new Error(`${operation} ended ${JSON.stringify(result)}`);
  }

  return result.value;
}
