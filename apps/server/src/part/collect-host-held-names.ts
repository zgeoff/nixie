import {
  buildHostHeldName,
  buildLegacyHostHeldName,
  parseStoredReference,
} from '@heynixie/credentials';
import type { ModelCredentials, ModelsConfig } from '@heynixie/models';
import { bindHarness, buildModelGrantRequest } from '@heynixie/models';

// The broker names that the config's host-held profiles give: a profile whose credential the
// secrets file lacks. The sandbox host owns those secrets, so cleanup never removes them. A
// deployment may hold either name of a profile.
export function collectHostHeldNames(
  models: Pick<ModelsConfig, 'profiles'>,
  credentials: Pick<ModelCredentials, 'resolveCredential'>,
): readonly string[] {
  const names = Object.values(models.profiles)
    .filter(
      (profile) =>
        parseStoredReference(profile.credential) === null &&
        credentials.resolveCredential({ class: 'model', reference: profile.credential }) === null,
    )
    .flatMap((profile) => {
      const request = buildModelGrantRequest(profile, bindHarness(profile).secretHeader);

      return [buildHostHeldName(request), buildLegacyHostHeldName(request)];
    });

  // Profiles that share a credential share a name, and a plan profile's two names are one.
  return [...new Set(names)];
}
