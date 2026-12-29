import { buildNixieCapabilities } from './build-nixie-capabilities.ts';
import type { NixieCapabilities } from './build-nixie-capabilities.ts';
import type { NixieFeatures } from './build-nixie-features.ts';
import type { NixieParts, UntypedFeature } from './types.ts';

// What is installed, and who may ask for each operation.
export interface NixieTables {
  // The distribution's own features, then any whose operations the host's types don't name.
  readonly features: readonly [...NixieFeatures['features'], ...UntypedFeature[]];

  // What each caller reaches now.
  readonly capabilities: NixieCapabilities;
}

export function buildNixieTables(
  parts: Pick<NixieParts, 'code' | 'computer' | 'scripts' | 'render'>,
  features: NixieTables['features'],
): NixieTables {
  return {
    features,
    capabilities: buildNixieCapabilities({
      hasCode: parts.code !== undefined,
      hasComputer: parts.computer !== undefined,
      hasScripts: parts.scripts !== undefined,
      hasRenderer: parts.render !== undefined,
      features,
    }),
  };
}
