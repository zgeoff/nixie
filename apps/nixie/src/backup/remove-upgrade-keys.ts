import { readdirSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

// Ends any upgrade once a start is good, so a forget from then on reaches every copy. The mark goes
// first: a kill between the two leaves keys the next good start removes, and never a marked copy
// without the keys a failed upgrade still needs.
export function removeUpgradeKeys(dataPath: string, apartFile: string): void {
  rmSync(`${dataPath}.upgrading`, { force: true });

  const parent = dirname(dataPath);
  const prefix = `${basename(dataPath)}.schema-`;

  for (const name of readdirSync(parent)) {
    if (name.startsWith(prefix) && !name.endsWith('.partial')) {
      rmSync(join(parent, name, apartFile), { force: true });
    }
  }
}
