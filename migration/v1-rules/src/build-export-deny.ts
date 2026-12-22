import { isRecord, pick } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { LOG_EXPORT } from './constants.ts';
import { isGlobMatch } from './fields/is-glob-match.ts';
import { pickCondition } from './pick-condition.ts';
import type { ConversionContext } from './types.ts';

export interface ExportDeny {
  readonly body: Readonly<Record<string, unknown>>;
  readonly notes: readonly string[];
  readonly attention: readonly string[];
}

// A v1 deny as a v2 deny on the host's export of the log, or null when it let v1's export command
// run, as an ask did. The host gets a rule of its own, because one that named every tool for the
// host would also stop the code that signs a device in.
export function buildExportDeny(
  name: string,
  v1: Readonly<Record<string, unknown>>,
  context: Pick<ConversionContext, 'effects' | 'hostID'>,
): ExportDeny | null {
  const met = pickExportChecks(v1);

  if (v1['outcome'] !== 'deny' || !context.effects.has(LOG_EXPORT) || met === null) {
    return null;
  }

  const blocks: readonly unknown[] = Array.isArray(v1['except']) ? v1['except'] : [];

  const except = blocks
    .filter((block) => isRecord(block))
    .map((block) => pickExportChecks(block))
    .filter((checks) => checks !== null);

  if (except.some((checks) => checks.length === 0)) {
    return null;
  }

  const condition = pickCondition(v1['cel'], 'hold');

  invariant(condition.kind === 'condition', 'a hold lets go of a condition v2 cannot read');

  return {
    body: {
      name,
      ruling: 'deny',
      actors: [context.hostID],
      effects: [LOG_EXPORT],
      ...(met.length === 0 ? {} : { checks: met }),
      ...(condition.cel === null ? {} : { condition: condition.cel }),
      ...(except.length === 0 ? {} : { except: except.map((checks) => ({ checks })) }),
      ...(typeof v1['expires'] === 'string' ? { expiresAtMs: Date.parse(v1['expires']) } : {}),
      ...(typeof v1['note'] === 'string' ? { note: v1['note'] } : {}),
    },
    notes: ["it stopped v1's nixie export, so it also denies the host's export of the log"],
    attention: condition.attention,
  };
}

// The checks on the path that are left once the match fields meet v1's call for the export, or null
// when they never meet it. v1 made that call in the conversation, from the user, with the effect
// export, one argument, and no task, destination or vault group.
function pickExportChecks(
  fields: Readonly<Record<string, unknown>>,
): readonly Readonly<Record<string, unknown>>[] | null {
  const isMet =
    isListed(fields['tools'], (pattern) => isGlobMatch(pattern, LOG_EXPORT)) &&
    isListed(fields['effects'], (effect) => effect === 'export') &&
    isListed(fields['contexts'], (name) => name === 'conversation') &&
    isListed(fields['sources'], (source) => source === 'owner') &&
    ['tasks', 'destinations', 'vaultGroups'].every((name) => fields[name] === undefined);

  const checks: readonly unknown[] = Array.isArray(fields['checks']) ? fields['checks'] : [];

  const onPath = checks
    .filter((check) => isRecord(check))
    .filter((check) => check['arg'] === 'path');

  return isMet && onPath.length === checks.length
    ? onPath.map((check) => pick(check, ['arg', 'op', 'value']))
    : null;
}

function isListed(listed: unknown, isMet: (item: string) => boolean): boolean {
  return !Array.isArray(listed) || listed.some((item) => typeof item === 'string' && isMet(item));
}
