import { expect, test } from 'bun:test';
import { isPublicHost } from './is-public-host.ts';

test.each(['tides.example', '93.184.216.34', '[2606:4700::1111]'])(
  'it takes %s as a host on the internet',
  (hostname) => {
    expect(isPublicHost(hostname)).toBe(true);
  },
);

test.each(['router', 'router.', '192.168.1.7', '10.0.0.4', '127.0.0.1', '[::1]', '[fd00::7]'])(
  'it takes %s as no host on the internet',
  (hostname) => {
    expect(isPublicHost(hostname)).toBe(false);
  },
);
