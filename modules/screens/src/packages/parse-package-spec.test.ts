import { expect, test } from 'bun:test';
import { parsePackageSpec } from './parse-package-spec.ts';

test.each([
  ['chart.js@4.4.6', 'chart.js', '4.4.6'],
  ['@scope/pkg@1.0.0-rc.1', '@scope/pkg', '1.0.0-rc.1'],
  ['pkg@1.0.0-0.3.7+build.5', 'pkg', '1.0.0-0.3.7+build.5'],
  ['pkg@0.0.0-a-b.1x', 'pkg', '0.0.0-a-b.1x'],
])('it splits %s into its name and its version', (spec, name, version) => {
  expect(parsePackageSpec(spec)).toStrictEqual({ name, version });
});

test.each([
  'chart.js',
  'chart.js@4',
  'chart.js@~4.4.0',
  'chart.js@latest',
  'chart.js@01.2.3',
  'chart.js@1.2.3-01',
  'chart.js@1.2.3-a..b',
  'chart.js@1.2.3-',
  'chart.js@1.2.3+',
  'Chart@1.0.0',
  '../x@1.0.0',
  'a/b@1.0.0',
  '%2e%2e@1.0.0',
  '@scope@1.0.0',
  'chart.js@1.0.0/../2.0.0',
])('it refuses %s', (spec) => {
  expect(parsePackageSpec(spec)).toBe(null);
});
