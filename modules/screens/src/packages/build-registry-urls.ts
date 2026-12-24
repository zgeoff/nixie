import { REGISTRY } from './constants.ts';
import type { PackageSpec } from './parse-package-spec.ts';

export interface RegistryURLs {
  // the registry's document for the one version
  readonly document: string;

  // Built here and never taken from the document, so nixie asks the registry alone.
  readonly tarball: string;
}

export function buildRegistryURLs(spec: PackageSpec): RegistryURLs {
  const base = spec.name.split('/').at(-1) ?? spec.name;

  return {
    document: `${REGISTRY}/${spec.name.replace('/', '%2F')}/${spec.version}`,
    tarball: `${REGISTRY}/${spec.name}/-/${base}-${spec.version}.tgz`,
  };
}
