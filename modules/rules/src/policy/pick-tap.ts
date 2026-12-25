import type { Tap } from './types.ts';

export interface TappedAction {
  readonly operation: string;
  readonly effects: readonly string[];
  readonly widensAccess: boolean;

  // whether the distribution has the action always ask
  readonly alwaysAsks: boolean;
}

const STRONGEST_FIRST = ['every-time', 'recent', 'none'] as const;

// The tap that an action takes: the strongest level a name of it has, which replaces the default,
// up or down.
export function pickTap(levels: 'none' | Readonly<Record<string, Tap>>, action: TappedAction): Tap {
  if (levels === 'none') {
    return 'none';
  }

  const named = new Set(
    [action.operation, ...action.effects].flatMap((name) =>
      Object.hasOwn(levels, name) ? (levels[name] ?? []) : [],
    ),
  );

  const strongest = STRONGEST_FIRST.find((level) => named.has(level));

  return strongest ?? (action.widensAccess || action.alwaysAsks ? 'recent' : 'none');
}
