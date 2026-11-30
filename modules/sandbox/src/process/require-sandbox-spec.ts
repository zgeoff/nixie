import { sandboxKinds } from '../sandbox/sandbox-kinds';
import type { SandboxSpec } from '../types';
import { SandboxSpecRefusedError } from './sandbox-spec-refused-error';

export function requireSandboxSpec(spec: SandboxSpec): void {
  requireExitRule(spec);

  if (spec.egress.kind !== sandboxKinds.get(spec.kind).egress) {
    throw new SandboxSpecRefusedError(
      `${spec.egress.kind} egress for a ${spec.kind} sandbox, whose kind allows ${sandboxKinds.get(spec.kind).egress}`,
    );
  }

  if (spec.egress.kind === 'allow' && spec.egress.hosts.length === 0) {
    throw new SandboxSpecRefusedError('allowed egress with no hosts');
  }

  if (spec.owner.length === 0) {
    throw new SandboxSpecRefusedError('no owner');
  }

  const limits = [spec.limits.vcpus, spec.limits.memoryMiB, spec.limits.diskMiB];

  if (!limits.every((value) => Number.isInteger(value) && value > 0)) {
    throw new SandboxSpecRefusedError('limits must be positive whole numbers');
  }
}

// A grant is an exit for whatever the sandbox holds, so a sandbox with public egress never holds
// one.
function requireExitRule(spec: SandboxSpec): void {
  if (spec.grants.length === 0 || spec.egress.kind === 'none') {
    return;
  }

  if (spec.egress.kind === 'public') {
    throw new SandboxSpecRefusedError('public egress with a grant');
  }

  if (sandboxKinds.get(spec.kind).hasExtraGrants !== true) {
    throw new SandboxSpecRefusedError(
      `a grant with egress outside a session that holds them (${spec.kind})`,
    );
  }
}
