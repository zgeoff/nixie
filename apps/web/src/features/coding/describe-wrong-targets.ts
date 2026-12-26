// A daemon and its target, as coding.connect takes a machine.
const TARGET_FORM = /^[a-z][a-z0-9-]{0,30}\/\S/u;

// Why nixie can't use the machines you typed, or null when it can. A start on a machine with no target
// would always fail.
export function describeWrongTargets(targets: readonly string[]): string | null {
  const wrong = targets.filter((target) => !TARGET_FORM.test(target));

  if (wrong.length === 0) {
    return null;
  }

  const lead = wrong.length === 1 ? 'This one has' : 'These have';

  return `Write each machine as daemon/target, such as studio/default. ${lead} another form: ${wrong.join(', ')}.`;
}
