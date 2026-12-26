import { expect, test } from 'bun:test';
import { parsePageAddress } from './parse-page-address.ts';

test.each([
  [
    'https://tides.test/a?b=1#c',
    {
      href: 'https://tides.test/a?b=1#c',
      host: 'tides.test',
      site: 'tides.test',
      origins: ['https://tides.test'],
    },
  ],
  [
    'http://Tides.TEST',
    {
      href: 'http://tides.test/',
      host: 'tides.test',
      site: 'tides.test',
      origins: ['https://tides.test', 'http://tides.test'],
    },
  ],
  [
    'http://tides.test:8080/a',
    {
      href: 'http://tides.test:8080/a',
      host: 'tides.test',
      site: 'tides.test:8080',
      origins: ['http://tides.test:8080'],
    },
  ],
  [
    'http://tides.test:80/a',
    {
      href: 'http://tides.test/a',
      host: 'tides.test',
      site: 'tides.test',
      origins: ['http://tides.test'],
    },
  ],
  [
    'https://bücher.test/',
    {
      href: 'https://xn--bcher-kva.test/',
      host: 'xn--bcher-kva.test',
      site: 'xn--bcher-kva.test',
      origins: ['https://xn--bcher-kva.test'],
    },
  ],
  [
    'https://gate:marrow@tides.test/a',
    {
      href: 'https://tides.test/a',
      host: 'tides.test',
      site: 'tides.test',
      origins: ['https://tides.test'],
    },
  ],
  [
    'https://quay.test@tides.test/',
    {
      href: 'https://tides.test/',
      host: 'tides.test',
      site: 'tides.test',
      origins: ['https://tides.test'],
    },
  ],
  [
    'http://Tides.TEST./a',
    {
      href: 'http://tides.test/a',
      host: 'tides.test',
      site: 'tides.test',
      origins: ['https://tides.test', 'http://tides.test'],
    },
  ],
  [
    'https://tides.test.:8443/a',
    {
      href: 'https://tides.test:8443/a',
      host: 'tides.test',
      site: 'tides.test:8443',
      origins: ['https://tides.test:8443'],
    },
  ],
])('it reads the address %s in the one form that nixie uses', (text, address) => {
  expect(parsePageAddress(text)).toStrictEqual({ kind: 'address', address });
});

// Each way to write a loopback address gives the address itself, so the network's check sees it.
test.each([
  'http://0x7f.1/',
  'http://2130706433/',
  'http://0177.0.0.1/',
  'http://127.1/',
  'http://127.0.0.1./',
])('it reads the host of %s as the address it stands for', (text) => {
  const parsed = parsePageAddress(text);

  expect(parsed).toMatchObject({ address: { host: '127.0.0.1' } });
});

test.each([
  'tides.test/a',
  'ftp://tides.test/a',
  'file:///etc/hosts',
  'https://tides.test../a',
  'https://./a',
  'ftp://gate:marrow@tides.test/a',
  'https://tides.test:0/',
  '',
])('it refuses the address %p', (text) => {
  expect(parsePageAddress(text).kind).toBe('invalid');
});
