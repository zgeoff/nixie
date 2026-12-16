import type { Decision } from '../types.ts';

// Only an explicit allow admits a call. Any other value denies, and a hold or a deny without a
// usable reason still holds or denies.
export function parseDecision(value: unknown): Decision {
  if (typeof value !== 'object' || value === null || !('kind' in value)) {
    return { kind: 'deny', reason: 'the policy gave no decision' };
  }

  if (value.kind === 'allow') {
    return { kind: 'allow' };
  }

  const reason =
    'reason' in value && typeof value.reason === 'string' && value.reason.trim() !== ''
      ? value.reason
      : null;

  if (value.kind === 'hold') {
    return { kind: 'hold', reason: reason ?? 'the policy gave no reason' };
  }

  if (value.kind === 'deny') {
    return { kind: 'deny', reason: reason ?? 'the policy gave no reason' };
  }

  return { kind: 'deny', reason: 'the policy gave no decision' };
}
