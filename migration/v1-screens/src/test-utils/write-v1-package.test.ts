import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeV1Package } from './write-v1-package.ts';

test('#writeV1Package puts each file in the folder of its package', () => {
  const sourceDir = mkdtempSync(join(tmpdir(), 'v1-package-'));

  onTestFinished(() => {
    rmSync(sourceDir, { recursive: true, force: true });
  });

  writeV1Package(sourceDir, { spec: 'leaflet@1.9.4', files: { 'dist/map.js': 'L={}' } });

  const file = join(sourceDir, 'device-packages', 'leaflet@1.9.4', 'dist', 'map.js');

  expect(readFileSync(file, 'utf8')).toBe('L={}');
});
