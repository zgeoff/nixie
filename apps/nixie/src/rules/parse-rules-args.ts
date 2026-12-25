import { parseArgs } from 'node:util';

export type RulesCommandName = 'rules' | 'proposals' | 'mandates';

export type RulesArgs =
  | { readonly kind: 'list'; readonly of: RulesCommandName }
  | { readonly kind: 'approve'; readonly proposal: string }
  | { readonly kind: 'reject'; readonly proposal: string; readonly reason: string | null }
  | { readonly kind: 'end'; readonly mandate: string }
  | { readonly kind: 'usage' };

// Reads what follows rules, proposals or mandates: list, approve <id>, reject <id> --reason <text> or
// end <id>. Any other word or flag, or an ID left out, is a usage mistake.
export function parseRulesArgs(command: RulesCommandName, args: readonly string[]): RulesArgs {
  const given = toGivenArgs(args);

  if (given === null) {
    return { kind: 'usage' };
  }

  const verb = given.verb;
  const id = given.id;
  const reason = given.reason;

  if (id === null) {
    return verb === 'list' && reason === null ? { kind: 'list', of: command } : { kind: 'usage' };
  }

  if (command === 'proposals' && verb === 'reject') {
    return { kind: 'reject', proposal: id, reason };
  }

  if (command === 'proposals' && verb === 'approve' && reason === null) {
    return { kind: 'approve', proposal: id };
  }

  return command === 'mandates' && verb === 'end' && reason === null
    ? { kind: 'end', mandate: id }
    : { kind: 'usage' };
}

interface GivenArgs {
  readonly verb: string;
  readonly id: string | null;
  readonly reason: string | null;
}

function toGivenArgs(args: readonly string[]): GivenArgs | null {
  try {
    const parsed = parseArgs({
      args: [...args],
      options: { reason: { type: 'string' } },
      allowPositionals: true,
    });

    const [verb, id, ...rest] = parsed.positionals;
    const reason = parsed.values.reason;

    return verb === undefined || id === '' || reason === '' || rest.length > 0
      ? null
      : { verb, id: id ?? null, reason: reason ?? null };
  } catch {
    return null;
  }
}
