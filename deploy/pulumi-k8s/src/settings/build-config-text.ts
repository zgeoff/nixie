import { BlockList, isIPv6 } from 'node:net';
import { DATA_PATH, NIXIE_PORT, ROOT_KEY_FILE, SECRETS_PATH } from '../constants.ts';
import type { NixieArgs, NixieSetting } from '../types.ts';
import { buildSecretFileName } from './build-secret-file-name.ts';

type Settings = Readonly<Record<string, NixieSetting | undefined>>;

const LOOPBACK = new BlockList();

LOOPBACK.addSubnet('127.0.0.0', 8, 'ipv4');
LOOPBACK.addAddress('::1', 'ipv6');

// The text of nixie's config.yaml, with one key on each line. Each value is JSON, which YAML reads as
// the same value, so a text that looks like a number stays a text.
export function buildConfigText(
  settings: Settings,
  secretFileKeys: readonly string[],
  deployment: Pick<NixieArgs, 'claimName'>,
): string {
  const paths: (readonly [string, string])[] = [];
  const listen = settings['listen'];

  if (typeof listen === 'string') {
    const address = listen.trim();
    const family = isIPv6(address) ? 'ipv6' : 'ipv4';

    if (address === '' || LOOPBACK.check(address, family)) {
      throw new Error(
        "settings can't take a loopback or empty listen address because probes use the pod IP",
      );
    }
  }

  const filled = Object.fromEntries(
    Object.entries(settings).filter(([, value]) => value !== undefined),
  );

  for (const key of secretFileKeys) {
    if (Object.hasOwn(filled, key)) {
      throw new Error(
        `secretFiles can't take ${key}: settings already has ${key}, so leave one of them out`,
      );
    }

    paths.push([key, `${SECRETS_PATH}/${buildSecretFileName(key)}`]);
  }

  const fixed = {
    port: NIXIE_PORT,
    root_key_path: `${SECRETS_PATH}/${ROOT_KEY_FILE}`,
    ...(deployment.claimName === undefined && { data_path: `${DATA_PATH}/nixie.db` }),
  };

  for (const [key, expected] of Object.entries(fixed)) {
    const fromSecret = secretFileKeys.includes(key);

    if (fromSecret || (filled[key] !== undefined && filled[key] !== expected)) {
      const source = fromSecret ? 'secretFiles' : 'settings';

      throw new Error(`${source} can't take ${key}: the deployment fixes ${key}, so leave it out`);
    }
  }

  return [...Object.entries(filled), ...paths]
    .map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}\n`)
    .join('');
}
