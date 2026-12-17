import type { Ruling, RulingReason } from '../types.ts';
import { parsePlainData } from './parse-plain-data.ts';

// Only an explicit allow admits an action. Any other value denies, and an ask or a deny without a
// usable reason still asks or denies.
export function parseRuling(value: unknown): Ruling {
  if (typeof value !== 'object' || value === null || !('kind' in value)) {
    return { kind: 'deny', reason: buildReason('the policy gave no ruling') };
  }

  const reason = 'reason' in value ? parseReason(value.reason) : null;

  if (value.kind === 'allow') {
    return { kind: 'allow', reason: reason ?? buildReason('the policy allowed it') };
  }

  if (value.kind === 'ask') {
    const expiresAtMs =
      'expiresAtMs' in value &&
      Number.isSafeInteger(value.expiresAtMs) &&
      typeof value.expiresAtMs === 'number'
        ? value.expiresAtMs
        : null;

    const ask = {
      kind: 'ask',
      reason: reason ?? buildReason('the policy gave no reason'),
    } as const;

    return expiresAtMs === null ? ask : { ...ask, expiresAtMs };
  }

  if (value.kind === 'deny') {
    return { kind: 'deny', reason: reason ?? buildReason('the policy gave no reason') };
  }

  return { kind: 'deny', reason: buildReason('the policy gave no ruling') };
}

function buildReason(text: string): RulingReason {
  return { text, credits: [] };
}

function parseReason(value: unknown): RulingReason | null {
  if (typeof value !== 'object' || value === null || !('text' in value)) {
    return null;
  }

  if (typeof value.text !== 'string' || value.text.trim() === '') {
    return null;
  }

  const credits =
    'credits' in value && Array.isArray(value.credits) ? value.credits.filter(isCredit) : [];

  const detail = 'detail' in value ? parsePlainData(value.detail) : null;

  if (detail === null || detail.kind === 'invalid') {
    return { text: value.text, credits };
  }

  return { text: value.text, credits, detail: detail.input };
}

function isCredit(value: unknown): value is RulingReason['credits'][number] {
  return (
    typeof value === 'object' &&
    value !== null &&
    'version' in value &&
    Number.isSafeInteger(value.version) &&
    'item' in value &&
    typeof value.item === 'object' &&
    value.item !== null &&
    'type' in value.item &&
    typeof value.item.type === 'string' &&
    /^[^.]+\.[^.]+$/u.test(value.item.type) &&
    'id' in value.item &&
    typeof value.item.id === 'string'
  );
}
