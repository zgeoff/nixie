import { expect, test } from 'bun:test';
import { isProxyBypassed } from './is-proxy-bypassed';

test.each([
  { label: 'an empty list', url: 'https://127.0.0.1:4430/send', noProxy: '', isBypassed: false },
  {
    label: 'a listed address',
    url: 'https://127.0.0.1:4430/send',
    noProxy: 'localhost, 127.0.0.1',
    isBypassed: true,
  },
  {
    label: 'a listed address with a port',
    url: 'https://127.0.0.1:4430/send',
    noProxy: '127.0.0.1:4430',
    isBypassed: true,
  },
  { label: 'a wildcard', url: 'https://push.example.org/send', noProxy: '*', isBypassed: true },
  {
    label: 'a parent domain',
    url: 'https://push.example.org/send',
    noProxy: '.example.org',
    isBypassed: true,
  },
  {
    label: 'a domain that only ends the same way',
    url: 'https://push.badexample.org/send',
    noProxy: 'example.org',
    isBypassed: false,
  },
  {
    label: 'an address range, for an address literal',
    url: 'https://10.1.2.3/send',
    noProxy: '10.0.0.0/8',
    isBypassed: true,
  },
  {
    label: 'an address range, for a host name',
    url: 'https://push.example.org/send',
    noProxy: '10.0.0.0/8',
    isBypassed: false,
  },
  {
    label: 'a listed IPv6 address',
    url: 'https://[::1]:4430/send',
    noProxy: '::1',
    isBypassed: true,
  },
  {
    label: 'an unlisted push service',
    url: 'https://push.example.org/send',
    noProxy: 'localhost,127.0.0.1,::1',
    isBypassed: false,
  },
])('it answers $isBypassed for $label', (row) => {
  expect(isProxyBypassed(row.url, row.noProxy)).toBe(row.isBypassed);
});
