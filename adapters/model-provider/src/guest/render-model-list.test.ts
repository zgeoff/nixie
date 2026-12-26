import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { renderModelList } from './render-model-list.ts';

test('it holds models.json to the provider package: run bun run models:list when this fails', async () => {
  const kept = await Bun.file(join(import.meta.dir, '../providers/models.json')).text();

  expect(kept === renderModelList()).toBeTrue();
});
