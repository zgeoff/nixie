import { expect, test } from 'bun:test';
import list from '../providers/models.json' with { type: 'json' };
import { listModels } from './list-models.ts';

test('it holds models.json to the provider package: run models:list when this fails', () => {
  const listed = listModels();

  expect(JSON.stringify(list)).toBe(JSON.stringify(listed));
});
