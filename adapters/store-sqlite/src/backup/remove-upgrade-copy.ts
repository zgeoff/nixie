import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { SizedCopy } from './pick-copy-plan.ts';
import type { UpgradeCopyRequest } from './types.ts';

export function removeUpgradeCopy(
  request: UpgradeCopyRequest,
  copy: SizedCopy,
  why: 'older' | 'no-room',
): void {
  const path = join(dirname(request.dataPath), copy.name);

  rmSync(path, { recursive: true, force: true });

  request.log('store.upgrade_copy_removed', { copy: path, bytes: copy.bytes, why });
}
