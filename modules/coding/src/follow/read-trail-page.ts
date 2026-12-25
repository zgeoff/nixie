import type { WorkerContext } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { runServiceCall } from '../call/run-service-call.ts';
import type { CodingParts, CodingScope, TrailOptions, TrailPage } from '../types.ts';

export async function readTrailPage(
  context: WorkerContext<CodingScope>,
  parts: CodingParts,
  options: TrailOptions,
): Promise<TrailPage> {
  const read = await runServiceCall(context, parts, (called) =>
    called.service.readEvents(called.line, options),
  );

  invariant(read.kind === 'ok', 'the trail is there while the service is');

  return read.value;
}
