import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface FixturePackage {
  // name@version
  readonly spec: string;

  // each file's text, by its path
  readonly files: Readonly<Record<string, string>>;
}

// Puts a package's files where v1 kept them, beside its database.
export function writeV1Package(sourceDir: string, added: FixturePackage): void {
  for (const [path, text] of Object.entries(added.files)) {
    const file = join(sourceDir, 'device-packages', added.spec, path);

    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}
