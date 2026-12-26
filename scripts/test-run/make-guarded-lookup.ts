// A system lookup of a host's addresses that answers for a loopback name alone. Any other name isn't
// found, as on a machine with no network, so a nixie that a test starts asks no real service.
export function makeGuardedLookup<Rest extends readonly unknown[], Answer>(
  lookup: (host: string, ...rest: Rest) => Promise<Answer>,
): (host: string, ...rest: Rest) => Promise<Answer> {
  return (host, ...rest) =>
    host === 'localhost' || host.endsWith('.localhost')
      ? lookup(host, ...rest)
      : Promise.reject(
          Object.assign(new Error(`a test never looks up an outside host: ${host}`), {
            code: 'ENOTFOUND',
          }),
        );
}
