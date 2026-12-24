import { expect, test } from 'bun:test';
import type { PlaceCommand } from '@heynixie/contract/host';
import { parsePlaceArgs } from './parse-place-args.ts';

test.each<[string[], PlaceCommand]>([
  [['list'], { kind: 'list' }],
  [['mark-known', '+44 7700 900123'], { kind: 'mark-known', place: '+44 7700 900123' }],
  [
    ['mark-known', 'sam@shop.example', '--name', 'Sam'],
    { kind: 'mark-known', place: 'sam@shop.example', name: 'Sam' },
  ],
  [['unmark', 'plc-1'], { kind: 'unmark', placeID: 'plc-1' }],
])('it reads %j', (args, command) => {
  expect(parsePlaceArgs(args)).toStrictEqual({ kind: 'command', command });
});

test.each<[string[]]>([
  [[]],
  [['block', 'shop.example']],
  [['list', 'shop.example']],
  [['list', '--name', 'Sam']],
  [['mark-known']],
  [['mark-known', '']],
  [['mark-known', 'shop.example', 'news.example']],
  [['mark-known', 'shop.example', '--name', '']],
  [['mark-known', 'shop.example', '--level', 'blocked']],
  [['unmark']],
  [['unmark', 'plc-1', '--name', 'Sam']],
])('it refuses %j as a usage mistake', (args) => {
  expect(parsePlaceArgs(args)).toStrictEqual({ kind: 'usage' });
});
