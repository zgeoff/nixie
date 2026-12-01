import { createECDH } from 'node:crypto';

interface PushConfig {
  readonly configLines: string[];
  readonly secretLines: string[];
}

// A new key pair for each start, so a journey never holds a key that another start made.
export function buildPushConfig(): PushConfig {
  const pair = createECDH('prime256v1');

  pair.generateKeys();

  return {
    configLines: [
      'channels:',
      '  push:',
      '    client_url: https://nixie.test',
      `    vapid_public_key: ${pair.getPublicKey().toString('base64url')}`,
      '    vapid_private_key: deployment:vapid_private_key',
    ],
    secretLines: [`  vapid_private_key: ${pair.getPrivateKey().toString('base64url')}`],
  };
}
