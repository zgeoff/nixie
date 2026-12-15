import { takeoverGuardedTools } from '@heynixie/connectors/computer';
import type { ToolShape } from '@heynixie/policy/rules';
import { toolShapes } from '@heynixie/policy/rules';

// A browser can reuse a control number on the next page. Earlier proposals can still be
// pending when the computer is off.
const temporaryTargets: ToolShape = {
  kind: 'temporary',
  tools: ['computer.browser_click', 'computer.browser_fill'],
};

// A command that a rule reads as a syntax tree, and the screen acts, which share one rule so that an
// answer on a site covers a click and a type there. The rule pins nothing but the host.
const computerToolShapes: readonly ToolShape[] = [
  { kind: 'command', tool: 'computer.run', argument: 'command' },
  {
    kind: 'destination',
    name: 'computer-screen-acts',
    tools: ['computer.screen_click', 'computer.screen_type'],
  },
];

interface ComputerListsConfig {
  readonly computer?: unknown;
}

// The log's projections read the lists from the first record, before any feature starts.
export function fillComputerLists(config: ComputerListsConfig): void {
  const shapes = config.computer === undefined ? [] : computerToolShapes;

  toolShapes.set([temporaryTargets, ...shapes]);
  takeoverGuardedTools.clear();
}
