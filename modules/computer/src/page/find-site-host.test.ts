import { expect, test } from 'bun:test';
import { findSiteHost } from './find-site-host.ts';

test.each([
  ['https://tide.example/shop?q=1', 'tide.example'],
  ['http://TIDE.example:8080/', 'tide.example'],
  ['blob:https://tide.example/6f1c', 'tide.example'],
  ['blob:null/6f1c', null],
  ['about:blank', null],
  ['file:///etc/passwd', null],
  ['data:text/html,tide', null],
  ['', null],
])('it reads the host of %p as %p', (address, expected) => {
  expect(findSiteHost(address)).toBe(expected);
});
