import type { DeploymentConfig } from '../deployment/deployment-config-schema';

export function findConversationClockMs(
  config: Pick<DeploymentConfig, 'models' | 'conversation'>,
): number | undefined {
  return config.conversation?.wake_after;
}
