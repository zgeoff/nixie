import { expect, test } from 'bun:test';
import { buildPushConfig } from './build-push-config';

test('it builds a push section for the client URL whose public key is an uncompressed P-256 point, and a 32-byte private key setting', () => {
  const config = buildPushConfig('http://127.0.0.1:4100');

  const publicKey = config.configLines
    .find((line) => line.includes('vapid_public_key:'))
    ?.split(': ')[1];

  const privateKey = config.secretLines[0]?.split(': ')[1];

  expect({
    head: config.configLines.slice(0, 3),
    privateKeyLine: config.configLines.at(-1),
    publicKeyBytes: Buffer.from(publicKey ?? '', 'base64url').length,
    privateKeyBytes: Buffer.from(privateKey ?? '', 'base64url').length,
  }).toStrictEqual({
    head: ['channels:', '  push:', '    client_url: http://127.0.0.1:4100'],
    privateKeyLine: '    vapid_private_key: deployment:vapid_private_key',
    publicKeyBytes: 65,
    privateKeyBytes: 32,
  });
});

test('it builds a new key pair for each start', () => {
  expect(buildPushConfig('https://nixie.test').secretLines).not.toStrictEqual(
    buildPushConfig('https://nixie.test').secretLines,
  );
});
