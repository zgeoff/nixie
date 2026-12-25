import type { Feature } from '@heynixie/kernel';
import type { TaskTool } from '@heynixie/tasks';

// Leaves out what no task is given by name, such as what waits for a trigger and what every task keeps.
const GIVEN: ReadonlySet<string> = new Set([
  'files.look',
  'yard.plant',
  'shed.order',
  'shed.paint',
  'threads.read',
  'time.now',
  'threads.wait',
  'tasks.create',
  'tasks.stop',
  'tasks.list',
]);

// The tools that a test's tasks may be given: those in the tasks column, then those that a feature
// brings.
export function listTestTaskTools(
  column: readonly string[],
  bringer: Feature,
): readonly TaskTool[] {
  const own = column.filter((name) => GIVEN.has(name)).map((name) => toTool(name, null));

  const brought = (bringer.features?.() ?? [])
    .flatMap((feature) => Object.keys(feature.operations))
    .map((name) => toTool(name, bringer.name));

  return [...own, ...brought];
}

function toTool(operation: string, broughtBy: string | null): TaskTool {
  const name = operation === 'threads.wait' ? 'triggers_set' : operation.replace('.', '_');

  return { name, operation, broughtBy, canRun: true };
}
