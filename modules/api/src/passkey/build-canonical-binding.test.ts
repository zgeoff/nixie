import { expect, test } from 'bun:test';
import { buildCanonicalBinding } from './build-canonical-binding';

test('#buildCanonicalBinding differs when the ticked places of an answer differ', () => {
  const base = {
    kind: 'answer' as const,
    proposalID: 'proposal-1',
    actionHash: 'sha256:abc',
    choice: 'approve' as const,
  };

  expect(buildCanonicalBinding({ ...base, tickedPlaces: [0] })).not.toBe(
    buildCanonicalBinding({ ...base, tickedPlaces: [0, 1] }),
  );
});

test.each([
  [
    { kind: 'admin' as const, action: 'turn_connection_off' as const, target: 'k3x9m2p7qa' },
    { kind: 'admin' as const, action: 'turn_connection_on' as const, target: 'k3x9m2p7qa' },
  ],
  [
    { kind: 'admin' as const, action: 'set_model_key' as const, target: 'work-key' },
    { kind: 'admin' as const, action: 'set_model_key' as const, target: 'other-key' },
  ],
])('#buildCanonicalBinding differs between two admin bindings', (first, second) => {
  expect(buildCanonicalBinding(first)).not.toBe(buildCanonicalBinding(second));
});
