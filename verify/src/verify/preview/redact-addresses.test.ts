import { expect, test } from 'bun:test';
import { redactAddresses } from './redact-addresses';

test.each([
  {
    name: 'a URL',
    text: 'no answer from http://previews.example:8417/rpc/previews/list, giving up',
    redacted: 'no answer from <address> giving up',
  },
  {
    name: "the service's host with a port",
    text: 'connect refused: previews.example:8417',
    redacted: 'connect refused: <address>',
  },
  {
    name: "the service's host alone",
    text: 'previews.example did not resolve',
    redacted: '<address> did not resolve',
  },
  { name: 'nothing from text with no address', text: 'Unauthorized', redacted: 'Unauthorized' },
])('it takes out $name', (row) => {
  expect(redactAddresses(row.text, 'http://previews.example:8417')).toBe(row.redacted);
});
