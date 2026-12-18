import { deploymentProvider } from '@heynixie/model-provider';
import type { ProviderProfile } from '@heynixie/model-provider';

export interface DeploymentModel {
  readonly profile: ProviderProfile;
  readonly contextWindow: number;
}

// The model that the deployment's NIXIE_MODEL_* settings name, as the only provider. The harness holds
// its key, so there is nothing to connect.
export function buildDeploymentModel(model: DeploymentModel) {
  const provider = deploymentProvider(model);

  return {
    providers: [provider],
    first: {
      choice: {
        provider: provider.id,
        model: model.profile.model,
        effort: model.profile.effort,
      },
    },
  };
}
