import { expect, test } from 'bun:test';
import { parseIPNetwork } from './parse-ip-network.ts';

test.each(['192.168.1.20/32', 'fd00::20/128', '10.0.0.0/8'])('it reads %p', (text) => {
  expect(parseIPNetwork(text)).toBe(text);
});

test.each(['192.168.1.20', 'shed.example/32', '192.168.1.20/33', '10.0.0.0/8 10.0.0.0/9'])(
  'it refuses %p',
  (text) => {
    expect(parseIPNetwork(text)).toBeNull();
  },
);
