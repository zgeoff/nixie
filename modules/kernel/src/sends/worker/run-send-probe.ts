import type { AnyOperation, AttemptContext, ProbeResult } from '../../types.ts';

// A probe that throws cannot tell.
export async function runSendProbe(
  send: NonNullable<AnyOperation['send']>,
  intent: unknown,
  context: AttemptContext,
): Promise<ProbeResult<unknown>> {
  if (send.probe === undefined) {
    return { kind: 'unknown' };
  }

  try {
    return await send.probe(intent, context);
  } catch {
    return { kind: 'unknown' };
  }
}
