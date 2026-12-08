interface PackageFile {
  readonly path: string;
  readonly text: string;
}

const dependencyFields = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
] as const;

// Each package.json that lists the named package in any of its dependency fields. Bun's isolated
// linker gives a package only what it lists, so a package that lists no dependency can't import it.
export function collectPackageDependents(name: string, files: readonly PackageFile[]): string[] {
  return files
    .filter((file) => {
      const manifest: unknown = JSON.parse(file.text);

      return dependencyFields.some((field) => hasDependency(manifest, field, name));
    })
    .map((file) => file.path);
}

function hasDependency(manifest: unknown, field: string, name: string): boolean {
  if (typeof manifest !== 'object' || manifest === null || !(field in manifest)) {
    return false;
  }

  const listed: unknown = Reflect.get(manifest, field);

  return typeof listed === 'object' && listed !== null && Object.hasOwn(listed, name);
}
