import type { PackageSpec } from './parse-package-spec.ts';

export interface RegistryURLs {
  // the registry's document for the one version
  readonly document: string;

  // Built here and never taken from the document, so nixie asks the registry alone.
  readonly tarball: string;
}

export function buildRegistryURLs(registry: string, spec: PackageSpec): RegistryURLs {
  const root = registry.replace(/\/+$/u, '');
  const base = spec.name.split('/').at(-1) ?? spec.name;

  return {
    document: `${root}/${spec.name.replace('/', '%2F')}/${spec.version}`,
    tarball: `${root}/${spec.name}/-/${base}-${spec.version}.tgz`,
  };
}
