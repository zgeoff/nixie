import { expect, test } from 'bun:test';
import { buildImpTestEnv } from './build-imp-test-env.ts';

test('it names impd, its token, both images and each IPv4 address that another machine could reach', () => {
  const env = buildImpTestEnv({
    impdURL: 'http://10.88.0.3:7070',
    token: 'garden-key',
    image: 'orchard',
    nextImage: 'orchard-next',
    interfaces: {
      lo: [
        {
          address: '127.0.0.1',
          netmask: '255.0.0.0',
          family: 'IPv4',
          mac: '00:00:00:00:00:00',
          internal: true,
          cidr: '127.0.0.1/8',
        },
      ],
      eth0: [
        {
          address: '10.1.0.4',
          netmask: '255.255.240.0',
          family: 'IPv4',
          mac: '02:00:00:00:00:01',
          internal: false,
          cidr: '10.1.0.4/20',
        },
        {
          address: 'fe80::1',
          netmask: 'ffff:ffff:ffff:ffff::',
          family: 'IPv6',
          mac: '02:00:00:00:00:01',
          internal: false,
          cidr: 'fe80::1/64',
          scopeid: 2,
        },
      ],
      podman0: [
        {
          address: '10.88.0.1',
          netmask: '255.255.0.0',
          family: 'IPv4',
          mac: '02:00:00:00:00:02',
          internal: false,
          cidr: '10.88.0.1/16',
        },
      ],
    },
  });

  expect(env).toBe(
    [
      'NIXIE_IMP_TEST_URL=http://10.88.0.3:7070',
      'NIXIE_IMP_TEST_TOKEN=garden-key',
      'NIXIE_IMP_TEST_IMAGE=orchard',
      'NIXIE_IMP_TEST_NEXT_IMAGE=orchard-next',
      'NIXIE_IMP_TEST_HOST_ADDRESSES=10.1.0.4,10.88.0.1',
      '',
    ].join('\n'),
  );
});
