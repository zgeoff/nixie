import type { AnyOperation, ProbeContext, ProbeResult } from '../../types.ts';

// A probe that throws cannot tell. It hands on the error it broke with, unless it was cut off.
export async function runSendProbe(
  send: NonNullable<AnyOperation['send']>,
  intent: unknown,
  context: ProbeContext,
  noteBroken: (error: unknown) => void,
): Promise<ProbeResult<unknown>> {
  if (send.probe === undefined) {
    return { kind: 'unknown' };
  }

  try {
    return await send.probe(intent, context);
  } catch (error) {
    if (!context.signal.aborted) {
      noteBroken(error);
    }

    return { kind: 'unknown' };
  }
}
