import { createECDH } from 'node:crypto';

export interface PushConfig {
  // the config's `channels.push` section
  readonly configLines: string[];

  // the VAPID private key's line, which goes under the secrets file's `settings`
  readonly secretLines: string[];
}

// A new key pair for each start, so a journey never holds a key that another start made.
export function buildPushConfig(): PushConfig {
  const pair = createECDH('prime256v1');

  pair.generateKeys();

  // getPrivateKey drops a leading zero byte, and a VAPID private key is always 32 bytes
  const privateKeyHex = pair.getPrivateKey().toString('hex').padStart(64, '0');

  return {
    configLines: [
      'channels:',
      '  push:',
      '    client_url: https://nixie.test',
      `    vapid_public_key: ${pair.getPublicKey().toString('base64url')}`,
      '    vapid_private_key: deployment:vapid_private_key',
    ],
    secretLines: [
      `  vapid_private_key: ${Buffer.from(privateKeyHex, 'hex').toString('base64url')}`,
    ],
  };
}
