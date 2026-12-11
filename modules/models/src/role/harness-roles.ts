import type { HarnessID } from '@heynixie/wire/guest';
import type { ModelRole } from '../types';

// The roles each harness serves, keyed as the capability table is. For null, a role's fit comes from
// the capability table and the role's needs.
export const harnessRoles: Readonly<Record<HarnessID, ReadonlySet<ModelRole> | null>> = {
  'agent-sdk': null,
  codex: null,
  loop: new Set(['conversation', 'task', 'checker']),
};
