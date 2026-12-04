import type { FeatureProcedures } from '@heynixie/api';
import type { VaultService } from '../vault-service';
import { createVaultProcedures } from './create-vault-procedures';

// What the vault adds to the API when it is on: its procedures, over the service that the server
// built from the vault section.
export function buildVaultFeatureProcedures(
  service: VaultService,
): Pick<FeatureProcedures, 'vault'> {
  return { vault: (context) => createVaultProcedures(context, service) };
}
