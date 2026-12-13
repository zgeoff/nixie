import { resolveRoleProfile } from '@heynixie/models';
import type { DeploymentConfig } from '../deployment/deployment-config-schema';

export function findConversationClockMs(
  config: Pick<DeploymentConfig, 'models' | 'conversation'>,
): number | undefined {
  return resolveRoleProfile(config.models, 'conversation').harness === 'loop'
    ? config.conversation?.wake_after
    : undefined;
}
