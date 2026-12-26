import { expect, test } from 'bun:test';
import { pickModelReach } from './pick-model-reach.ts';

test.each([
  ['https://models.example.test/anthropic', { origin: 'https://models.example.test' }],
  ['https://models.example.test:8443/v1', { origin: 'https://models.example.test:8443' }],
  ['http://localhost:8080/v1', { origin: 'http://localhost:8080' }],
  ['http://127.0.0.1:8080', { origin: 'http://127.0.0.1:8080' }],
  ['http://[::1]:8080', { origin: 'http://[::1]:8080' }],
  ['https://203.0.113.4', { origin: 'https://203.0.113.4' }],
  [
    'http://192.168.1.20:8080/v1',
    { origin: 'http://192.168.1.20:8080', within: '192.168.1.20/32' },
  ],
  ['http://10.4.0.9', { origin: 'http://10.4.0.9', within: '10.4.0.9/32' }],
  ['https://172.31.255.254', { origin: 'https://172.31.255.254', within: '172.31.255.254/32' }],
  ['https://172.32.0.1', { origin: 'https://172.32.0.1' }],
])('it names where a model at %s is', (baseURL, reach) => {
  expect(pickModelReach({ baseURL })).toStrictEqual(reach);
});
