import type { NixieArgs } from '../types.ts';

export function buildTestNixieArgs(): NixieArgs {
  return {
    namespace: 'assistant',
    image: `ghcr.io/example/nixie:1.2.3@sha256:${'1'.repeat(64)}`,
    origin: 'https://nixie.example.com',
    rootKey: Buffer.alloc(32, 7).toString('base64'),
    storageClassName: 'local-retain',
    settings: { owner_zone: 'Europe/Lisbon' },
    secretFiles: { impd_token_path: 'an invented token' },
  };
}
