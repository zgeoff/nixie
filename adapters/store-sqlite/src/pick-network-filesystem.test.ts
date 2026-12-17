import { expect, test } from 'bun:test';
import { pickNetworkFilesystem } from './pick-network-filesystem.ts';

test.each([
  ['nfs', 0x69_69],
  ['cifs', 0xff_53_4d_42],
  ['smb2', 0xfe_53_4d_42],
  ['9p', 0x01_02_19_97],
])('it names %s as a network filesystem', (name, type) => {
  expect(pickNetworkFilesystem(type)).toBe(name);
});

test.each([
  ['ext4', 0xef_53],
  ['xfs', 0x58_46_53_42],
  ['btrfs', 0x91_23_68_3e],
  ['overlayfs', 0x79_4c_76_30],
  ['tmpfs', 0x01_02_19_94],
])('it names no network filesystem for %s', (_name, type) => {
  expect(pickNetworkFilesystem(type)).toBeUndefined();
});
