import { createECDH } from 'node:crypto';

export interface PushConfig {
  // the config's `channels.push` section
  readonly configLines: string[];

  // the VAPID private key's line, which goes under the secrets file's `settings`
  readonly secretLines: string[];
}

// A new key pair for each start, so a journey never holds a key that another start made. A push
// links to the client at the client URL, so a browser that taps it opens that client.
export function buildPushConfig(clientURL: string): PushConfig {
  const pair = createECDH('prime256v1');

  pair.generateKeys();

  // getPrivateKey drops a leading zero byte, and a VAPID private key is always 32 bytes
  const privateKeyHex = pair.getPrivateKey().toString('hex').padStart(64, '0');

  return {
    configLines: [
      'channels:',
      '  push:',
      `    client_url: ${clientURL}`,
      `    vapid_public_key: ${pair.getPublicKey().toString('base64url')}`,
      '    vapid_private_key: deployment:vapid_private_key',
    ],
    secretLines: [
      `  vapid_private_key: ${Buffer.from(privateKeyHex, 'hex').toString('base64url')}`,
    ],
  };
}
