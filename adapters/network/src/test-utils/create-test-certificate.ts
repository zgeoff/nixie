import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface TestCertificate {
  readonly cert: string;
  readonly key: string;
}

// A self-signed certificate for the names, made fresh for each test, so no key is ever committed.
// A test passes its cert as the certificate authority that trusts it. It holds for days, or for one.
export async function createTestCertificate(
  names: readonly string[],
  days = 1,
): Promise<TestCertificate> {
  const directory = await mkdtemp(join(tmpdir(), 'network-cert-'));

  try {
    const result = Bun.spawnSync([
      'openssl',
      'req',
      '-x509',
      '-newkey',
      'ec',
      '-pkeyopt',
      'ec_paramgen_curve:prime256v1',
      '-nodes',
      '-days',
      String(days),
      '-subj',
      `/CN=${names[0] ?? 'test'}`,
      '-addext',
      `subjectAltName=${names.map((name) => `DNS:${name}`).join(',')}`,
      '-keyout',
      join(directory, 'key.pem'),
      '-out',
      join(directory, 'cert.pem'),
    ]);

    if (result.exitCode !== 0) {
      throw new Error(`openssl failed: ${result.stderr.toString()}`);
    }

    return {
      cert: await readFile(join(directory, 'cert.pem'), 'utf8'),
      key: await readFile(join(directory, 'key.pem'), 'utf8'),
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
