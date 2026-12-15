import type { SecretGuard } from '@heynixie/connectors/computer';
import type { OwnValueSet } from '@heynixie/credentials';
import { buildGuardedForms, scrubMarkedText } from '@heynixie/egress/credential';
import { readGuardedValues } from './read-guarded-values';

// The guard web fetch uses on a page before it splits the page into parts: the vault's guard, with
// nixie's own values cut too. A value split across 2 parts would pass the recorder's scrub of each
// part, so the whole page is scrubbed once, before the split.
export function makePageGuard(
  ownValues: Pick<OwnValueSet, 'read'>,
  readVaultGuard: () => SecretGuard,
  minChars: number,
): SecretGuard {
  return {
    readScrubber: async () => {
      const own = await readGuardedValues(ownValues, undefined);

      const forms = buildGuardedForms(own, minChars);

      const scrubVault = await readVaultGuard().readScrubber();

      return (text) => {
        const scrubbed = forms.length === 0 ? text : scrubMarkedText(text, forms);

        return scrubVault(scrubbed);
      };
    },
    probeBrowserSecret: (scan) => readVaultGuard().probeBrowserSecret(scan),
    readURLRefusal: (url) => readVaultGuard().readURLRefusal(url),
  };
}
