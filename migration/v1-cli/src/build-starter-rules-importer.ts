import { buildNixieBaseRules } from '@heynixie/nixie';
import type { Actors } from '@heynixie/nixie';
import type { FeatureImporter } from '@heynixie/v1-import/extension';

// Writes the distribution's base rules first in the conversion window, so an imported installation
// still signs a device in, takes a host-issued code and cancels a reminder unasked when its v1 rules
// hold none for them. The user's own v1 rules decide the rest. It claims no v1 table.
export function buildStarterRulesImporter(readActors: () => Actors | null): FeatureImporter {
  return {
    name: 'starter rules',
    tables: [],
    check: () => Promise.resolve([]),
    run: () => Promise.resolve({ counts: {}, accounted: {}, excluded: [] }),
    convert: async (_source, session) => {
      const actors = readActors();

      if (actors === null) {
        return {
          applied: [],
          pending: [],
          unrepresentable: [],
          refusals: [
            {
              code: 'starter-rules',
              detail: 'the conversion window started no host that bound the actors',
            },
          ],
        };
      }

      const applied = [];

      for (const body of buildNixieBaseRules(actors)) {
        const written = await session.act('owner', 'rules.change', { kind: 'write', body });

        if (written.kind !== 'done') {
          return {
            applied,
            pending: [],
            unrepresentable: [],
            refusals: [
              {
                code: 'starter-rules',
                detail: `the starter rule ${body.name} ended ${written.kind}, so nobody could sign in`,
              },
            ],
          };
        }

        applied.push({ what: `starter rule ${body.name}`, detail: 'written as yours' });
      }

      return { applied, pending: [], unrepresentable: [] };
    },
    verify: () => Promise.resolve([]),
  };
}
