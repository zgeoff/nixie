import { buildDeploymentConfigSchema } from '../deployment/deployment-config-schema';
import { buildServerPartDeclarations } from '../part/server-part-declarations';
import type { CardProvider } from './card-provider';

export function buildServerComposition(cards: CardProvider) {
  return {
    schema: buildDeploymentConfigSchema(cards.feature),
    declarations: buildServerPartDeclarations(cards),
  };
}
