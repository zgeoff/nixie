import { join } from 'node:path';
import { z } from 'zod';

const manifestSchema = z.object({ exports: z.record(z.string(), z.string()) });

export interface SplitExports {
  readonly exportKeys: readonly string[];

  readonly missingSubpaths: readonly string[];

  readonly misplaced: readonly { readonly subpath: string; readonly target: string | undefined }[];

  readonly unfound: readonly string[];
}

// Reads the exports map of the package in a folder, and checks each listed subpath: the map holds
// it, it points at the entry file that a split package keeps for it, and that file exists.
export async function readSplitExports(
  rootDir: string,
  directory: string,
  subpaths: readonly string[],
): Promise<SplitExports> {
  const manifest: unknown = await Bun.file(join(rootDir, directory, 'package.json')).json();

  const exposed = manifestSchema.parse(manifest).exports;

  const probes = await Promise.all(
    subpaths.map(async (subpath) => ({
      subpath,
      target: exposed[subpath],
      found: await Bun.file(join(rootDir, directory, exposed[subpath] ?? '')).exists(),
    })),
  );

  return {
    exportKeys: Object.keys(exposed),
    missingSubpaths: subpaths.filter((subpath) => !(subpath in exposed)),
    misplaced: probes
      .filter((probe) => probe.target !== pickEntryPath(probe.subpath))
      .map((probe) => ({ subpath: probe.subpath, target: probe.target })),
    unfound: probes.filter((probe) => !probe.found).map((probe) => probe.subpath),
  };
}

function pickEntryPath(subpath: string): string {
  const name = subpath.slice('./'.length);

  return name.startsWith('test-') ? `./src/${name}/index.ts` : `./src/entries/${name}/index.ts`;
}
