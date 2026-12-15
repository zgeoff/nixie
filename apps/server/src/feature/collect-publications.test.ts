import { expect, test } from 'bun:test';
import { toolActions } from '../action/tool-actions';
import { startPartGraph } from '../part/start-part-graph';
import { collectPublications } from './collect-publications';
import { createSlot } from './create-slot';
import { defineFeature } from './define-feature';
import { runtimeFeatures } from './runtime-features';

test('it lets a publisher for another slot depend on actions', async () => {
  const status = createSlot<string>();

  const unrelated = defineFeature({
    id: 'reminders',
    history: { projections: [] },
    provide: () => [],
    needs: ['actions'],
    start: () => Promise.resolve('started'),
    publish: [status.fromRuntime<string>((value) => value)],
  });

  const selected = collectPublications([...runtimeFeatures, unrelated], Object.values(toolActions));

  expect(selected.map((publication) => publication.name)).toStrictEqual([
    'voice',
    'voice',
    'phone',
    'vault',
    'wallet',
  ]);

  const graph = startPartGraph<{ actions: string; reminders: string }>([
    {
      name: 'reminders',
      needs: unrelated.part.needs,
      start: (parts) => Promise.resolve(parts.get('actions')),
    },
    {
      name: 'actions',
      needs: [],
      needsIfEnabled: collectPublications([unrelated], Object.values(toolActions)).map(
        (publication) => publication.name,
      ),
      start: () => Promise.resolve('actions started'),
    },
  ]);

  const value = await graph.waitFor('reminders');

  expect(value).toBe('actions started');
});
