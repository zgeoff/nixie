import { systemClock } from '@zgeoff/std';
import { buildNixieCapabilities } from './build-nixie-capabilities.ts';
import { buildNixieFeatures } from './build-nixie-features.ts';
import { systemIDs } from './system-ids.ts';

// The distribution's features and services with no installation and no model, for what reads them
// without starting a host: the schema's revisions and the one-time import.
export function buildIdleNixie() {
  return buildNixieFeatures({
    actors: {
      owner: { id: 'owner', label: 'you' },
      assistant: { id: 'assistant', label: 'the assistant' },
    },
    operationsFor: buildNixieCapabilities({ hasCode: false }).forKind,
    grantableOperations: buildNixieCapabilities({ hasCode: true }).for('tasks'),
    zone: () => 'UTC',
    ids: systemIDs,
    ownerName: null,
    model: null,
    wakeAfterMs: null,
    codeRunner: null,
    clock: systemClock,
  });
}
