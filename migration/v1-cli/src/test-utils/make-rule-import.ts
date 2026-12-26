import type { Import } from '@heynixie/kernel';
import type { NixieRole } from '@heynixie/nixie';
import invariant from 'tiny-invariant';

// Writes a rule as yours while the installation is filled, as a distribution's starter rules do.
export function makeRuleImport(body: Readonly<Record<string, unknown>>): Import<NixieRole> {
  return async (into) => {
    const written = await into.act('owner', 'rules.change', { kind: 'write', body });

    invariant(written.kind === 'done', `the rule ended ${written.kind}`);
  };
}
