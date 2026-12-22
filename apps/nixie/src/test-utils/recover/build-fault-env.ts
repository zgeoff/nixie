type Env = Readonly<Record<string, string | undefined>>;

// The env option that starts nixie on settings alone. The process kit lays the option over the
// environment this process inherited, so each setting of nixie's found there is set to undefined,
// which leaves it out of the child.
export function buildFaultEnv(inherited: Env, settings: Env): Env {
  const cleared = Object.keys(inherited)
    .filter((name) => name.startsWith('NIXIE_'))
    .map((name) => [name, undefined] as const);

  return { ...Object.fromEntries(cleared), ...settings };
}
