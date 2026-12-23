import type { NetworkInterfaceInfo } from 'node:os';

interface ImpTestHost {
  readonly impdURL: string;
  readonly token: string;
  readonly image: string;
  readonly nextImage: string;
  readonly interfaces: Readonly<Record<string, readonly NetworkInterfaceInfo[] | undefined>>;
}

// The variables that turn the imp tests on, as lines for the file that GITHUB_ENV names. A guest
// must reach none of the host's addresses, so they hold each one that another machine could route to.
export function buildImpTestEnv(host: ImpTestHost): string {
  const hostAddresses = Object.values(host.interfaces)
    .flatMap((addresses) => addresses ?? [])
    .filter((address) => address.family === 'IPv4' && !address.internal)
    .map((address) => address.address);

  return [
    `NIXIE_IMP_TEST_URL=${host.impdURL}`,
    `NIXIE_IMP_TEST_TOKEN=${host.token}`,
    `NIXIE_IMP_TEST_IMAGE=${host.image}`,
    `NIXIE_IMP_TEST_NEXT_IMAGE=${host.nextImage}`,
    `NIXIE_IMP_TEST_HOST_ADDRESSES=${hostAddresses.join(',')}`,
    '',
  ].join('\n');
}
