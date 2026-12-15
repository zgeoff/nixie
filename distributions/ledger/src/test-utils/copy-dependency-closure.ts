import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';

const manifest = z.object({
  name: z.string(),
  dependencies: z.record(z.string(), z.string()).default({}),
});

// Copies a workspace package and every workspace package it declares, transitively, into
// `<target>/node_modules`, and links each third-party dependency from where the workspace resolved
// it. Nothing outside the copy can be imported, so an undeclared or removed package fails to load.
export function copyDependencyClosure(packageDirectory: string, target: string): string[] {
  const copied = new Set<string>();

  const pending = [realpathSync(packageDirectory)];

  for (let directory = pending.pop(); directory !== undefined; directory = pending.pop()) {
    const text = readFileSync(join(directory, 'package.json'), 'utf8');
    const parsed = manifest.parse(JSON.parse(text));

    if (!copied.has(parsed.name)) {
      copied.add(parsed.name);

      copyPackage(directory, join(target, 'node_modules', parsed.name));

      pending.push(...linkDependencies(directory, parsed.dependencies, target));
    }
  }

  return [...copied].filter((name) => name.startsWith('@heynixie/')).toSorted();
}

function copyPackage(directory: string, destination: string): void {
  mkdirSync(dirname(destination), { recursive: true });
  cpSync(join(directory, 'package.json'), join(destination, 'package.json'));
  cpSync(join(directory, 'src'), join(destination, 'src'), { recursive: true });
}

function linkDependencies(
  directory: string,
  dependencies: Record<string, string>,
  target: string,
): string[] {
  const workspace: string[] = [];

  for (const [dependency, version] of Object.entries(dependencies)) {
    const resolved = realpathSync(join(directory, 'node_modules', dependency));
    const link = join(target, 'node_modules', dependency);

    if (version.startsWith('workspace:')) {
      workspace.push(resolved);
    } else if (!existsSync(link)) {
      mkdirSync(dirname(link), { recursive: true });
      symlinkSync(resolved, link);
    }
  }

  return workspace;
}
