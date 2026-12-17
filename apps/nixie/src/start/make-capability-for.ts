import type { Actor, Host, OperationMap, SubjectRef, UntypedCapability } from '@heynixie/kernel';
import invariant from 'tiny-invariant';

// Grants one actor a capability over the named operations the host installed, with the given
// cause, for a reach that a feature computes at run time, such as a task's tools.
export function makeCapabilityFor<Ops extends OperationMap>(
  host: Host<Ops>,
  actor: Actor,
  installed: ReadonlySet<string>,
): (reach: readonly string[], cause: readonly SubjectRef[]) => UntypedCapability {
  return (reach, cause) => {
    invariant(
      reach.every((name): name is keyof Ops & string => installed.has(name)),
      `a capability reaches an operation the host did not install: ${reach.filter((name) => !installed.has(name)).join(', ')}`,
    );

    return host.capability(actor, reach, { cause });
  };
}
