// The imports that break the split between the system and the content modules: a system file that
// imports a feature, or a feature that imports another feature. Paths are relative to src.
export function collectCrossImports(
  files: readonly { readonly path: string; readonly imports: readonly string[] }[],
): readonly string[] {
  return files.flatMap((sourceFile) => {
    const owner = pickOwner(sourceFile.path);

    return sourceFile.imports
      .map((specifier) => resolveImport(sourceFile.path, specifier))
      .filter((target) => target !== null && isCrossing(owner, pickOwner(target)))
      .map((target) => `${sourceFile.path} imports ${target}`);
  });
}

function pickOwner(path: string): string | null {
  const [area, name] = path.split('/');

  if (area === 'system') {
    return 'system';
  }

  return area === 'features' && name !== undefined ? `features/${name}` : null;
}

function resolveImport(from: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) {
    return null;
  }

  const parts = from.split('/').slice(0, -1);

  for (const step of specifier.split('/')) {
    if (step === '..') {
      parts.pop();
    } else if (step !== '.') {
      parts.push(step);
    }
  }

  return parts.join('/');
}

function isCrossing(from: string | null, to: string | null): boolean {
  if (from === null || to === null || from === to || to === 'system') {
    return false;
  }

  return true;
}
