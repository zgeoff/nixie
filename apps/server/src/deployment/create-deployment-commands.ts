import { healthReportSchema } from '@heynixie/ops';
import { loadSandboxManifest } from '../sandbox/load-sandbox-manifest';
import { printSandboxManifest } from '../sandbox/print-sandbox-manifest';
import type { CLIFlags, CLIIO, Command } from '../types';
import { readHealthAddress } from './read-health-address';

export function createDeploymentCommands(): readonly (readonly [string, Command])[] {
  return [
    ['health', (flags, io) => runHealth(flags.config, flags.live, io)],
    ['sandbox-manifest', (flags, io) => runSandboxManifest(flags, io)],
  ];
}

async function runHealth(configPath: string, isLive: boolean, io: CLIIO): Promise<number> {
  const address = await readHealthAddress(configPath);

  const path = isLive ? 'live' : 'ready';

  const response = await Bun.fetch(`http://${address.host}:${address.port}/health/${path}`);
  const report = await response.text();

  io.print(report);

  return healthReportSchema.parse(JSON.parse(report)).status === 'ready' ? 0 : 1;
}

async function runSandboxManifest(flags: CLIFlags, io: CLIIO): Promise<number> {
  const images = await loadSandboxManifest(flags.manifest);

  const needs = flags.needed ? await readImageNeeds(flags.config) : null;

  io.print(printSandboxManifest(images, needs));

  return 0;
}

// The part declarations load every module's schemas, so only the command that lists the images a
// configuration needs pays for them, and the health probe does not.
async function readImageNeeds(configPath: string) {
  const [needs, declarations, loader] = await Promise.all([
    import('../part/list-image-needs'),
    import('../part/server-part-declarations'),
    import('./load-deployment-config'),
  ]);

  const config = await loader.loadDeploymentConfig(configPath);

  return needs.listImageNeeds(config, declarations.serverPartDeclarations);
}
