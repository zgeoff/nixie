import { buildValueProblems } from '@heynixie/screen-page';
import { WIDGET_LIMITS } from '../constants.ts';
import { readInstanceRows } from '../state/read-instance-rows.ts';
import type { ScreensRead } from '../types.ts';
import type { WidgetManifest } from '../widgets/constants.ts';
import type { InstanceWrite } from './write-instance.ts';

export type InstanceRefusal =
  | { readonly kind: 'name-taken'; readonly name: string }
  | {
      readonly kind: 'inputs-do-not-fit';
      readonly instances: { name: string; problems: string[] }[];
    };

// Why an instance can't have the name or the inputs, or null.
export async function readInstanceRefusal(
  tx: ScreensRead,
  manifest: WidgetManifest,
  write: InstanceWrite,
): Promise<InstanceRefusal | null> {
  const instances = await readInstanceRows(tx, 'all');

  const isTaken = instances.some(
    (one) => !one.isRetired && one.name === write.name && one.instanceID !== write.instanceID,
  );

  if (isTaken) {
    return { kind: 'name-taken', name: write.name };
  }

  const isTooBig = Buffer.byteLength(JSON.stringify(write.inputs)) > WIDGET_LIMITS.inputBytes;

  const problems = isTooBig
    ? ['The inputs are larger than 16 KiB.']
    : buildValueProblems(manifest.inputs ?? {}, write.inputs, 'inputs');

  return problems.length === 0
    ? null
    : { kind: 'inputs-do-not-fit', instances: [{ name: write.name, problems: [...problems] }] };
}
