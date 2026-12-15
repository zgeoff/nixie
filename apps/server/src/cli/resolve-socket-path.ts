import { join } from 'node:path';

export async function resolveSocketPath(configPath: string): Promise<string> {
  // The deployment schema loads every module's part declarations, so only a command that needs it
  // pays for it.
  const loader = await import('../deployment/load-deployment-config');
  const config = await loader.loadDeploymentConfig(configPath);

  return join(config.server.dataDir, 'run', 'control.sock');
}
