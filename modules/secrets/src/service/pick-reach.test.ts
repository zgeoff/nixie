import { expect, test } from 'bun:test';
import { pickReach } from './pick-reach.ts';

test.each([
  {
    title: 'the host that you named, at another port',
    origin: 'https://tools.test:8443',
    within: '192.168.1.0/24',
    expected: { origin: 'https://tools.test:8443', within: '192.168.1.0/24' },
  },
  {
    title: 'another host, which the server named',
    origin: 'https://printer.test',
    within: '192.168.1.0/24',
    expected: { origin: 'https://printer.test' },
  },
  {
    title: 'a public server',
    origin: 'https://tools.test',
    within: undefined,
    expected: { origin: 'https://tools.test' },
  },
])('it gives the private range as it should to $title', (row) => {
  const reach = pickReach({
    origin: row.origin,
    sites: { origins: ['https://tools.test'] },
    within: row.within,
  });

  expect(reach).toStrictEqual(row.expected);
});
