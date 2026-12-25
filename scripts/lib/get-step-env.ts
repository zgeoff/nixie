// A step script takes its inputs from the step's env:. A name the step leaves out is a fault in the
// workflow, and so is an empty value, which is what an output that no step wrote expands to.
export function getStepEnv(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
): string {
  const value = env[name] ?? '';

  if (value === '') {
    throw new Error(`the step sets no ${name} in its env`);
  }

  return value;
}
