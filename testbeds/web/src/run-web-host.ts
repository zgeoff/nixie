import { join } from 'node:path';
import { buildSyntheticModel } from './build-synthetic-model.ts';
import { startWebHost } from './start-web-host.ts';

// Serves the built web client on a synthetic local nixie for a look by hand: bun run build in
// packages/web first, then bun run start here. It listens on 127.0.0.1 only, on NIXIE_WEB_PORT or a free
// port, and prints the address and the token to sign in with.
const host = await startWebHost({
  provider: buildSyntheticModel({ wordDelayMs: 60 }),
  webFolder: join(import.meta.dir, '..', '..', '..', 'packages', 'web', 'dist'),
  holdWord: 'approval',
  port: Number(process.env['NIXIE_WEB_PORT'] ?? '0'),
});

console.log(`synthetic nixie at ${host.url}`);
console.log(`token ${host.token}`);

process.on('SIGINT', () => {
  void stopHost();
});

async function stopHost(): Promise<void> {
  await host.stop();

  process.exit(0);
}
