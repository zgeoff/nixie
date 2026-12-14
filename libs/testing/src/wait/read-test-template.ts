import { cp } from 'node:fs/promises';
import type { ReadTemplateOptions } from '@zgeoff/testing/fs';
import { createTempDir, readTemplate } from '@zgeoff/testing/fs';
import { pointTmpdirAtMemory } from '../memory/point-tmpdir-at-memory';
import { buildTemplateName } from './build-template-name';

export interface TestTemplateOptions extends ReadTemplateOptions {
  // The checkout whose absolute paths the build bakes in. Pass it for a build that embeds a path,
  // and leave it out for a build that embeds none, so every checkout shares one template.
  readonly checkout?: string;

  // Each database migration commits separately. Make those writes in the test temp directory
  // and copy the closed database to the shared cache once.
  readonly writeInTempDir?: boolean;
}

// The kit shares one template folder across checkouts. A build that bakes in its checkout's paths
// passes `checkout`, which joins the name so each checkout builds its own; any other build keeps
// its plain name, so a new checkout reuses the template that another one built.
export function readTestTemplate(options: TestTemplateOptions): Promise<string> {
  pointTmpdirAtMemory(process.env);

  const { checkout, writeInTempDir, write, ...kitOptions } = options;

  return readTemplate({
    ...kitOptions,
    name: checkout === undefined ? options.name : buildTemplateName(options.name, checkout),
    write: writeInTempDir === true ? (building) => writeFromTempDir(building, write) : write,
  });
}

async function writeFromTempDir(
  building: string,
  write: ReadTemplateOptions['write'],
): Promise<void> {
  const directory = createTempDir('nixie-template-', { cleanup: 'manual' });

  try {
    await write(directory.path);
    await cp(directory.path, building, { recursive: true });
  } finally {
    directory.remove();
  }
}
