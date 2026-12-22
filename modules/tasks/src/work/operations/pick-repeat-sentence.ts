export interface KeptParts {
  readonly isOngoing: boolean;

  // The task's own limits, null for one that takes the user's default.
  readonly turns: number | null;
  readonly dollars: number | null;

  // What it was given by name, or null for all that a task may hold.
  readonly actions: readonly string[] | null;
  readonly persona: boolean;
  readonly memory: boolean;
}

// The parts a call gave. One it left out asks for no change.
export type AskedParts = {
  readonly [Name in keyof KeptParts]?: NonNullable<KeptParts[Name]> | undefined;
};

// What to tell a caller who creates a task again under the same name and brief: each part it gave
// that differs and stays as it was, or null when none does. No operation changes one of them on a task
// that is there: a raise of limits reaches only the run that is held at one.
export function pickRepeatSentence(kept: KeptParts, asked: AskedParts): string | null {
  const parts = [
    ...(isChanged(kept.isOngoing, asked.isOngoing) ? ['whether it is ongoing'] : []),
    ...(isChanged(toSortedText(kept.actions), toSortedText(asked.actions) ?? undefined)
      ? ['its tools']
      : []),
    ...(isChanged(kept.turns, asked.turns) ? ['its limit of turns'] : []),
    ...(isChanged(kept.dollars, asked.dollars) ? ['its dollar limit'] : []),
    ...(isChanged(kept.persona, asked.persona) ? ['whether it reads the persona'] : []),
    ...(isChanged(kept.memory, asked.memory) ? ['whether it reads the memory'] : []),
  ];

  return parts.length === 0
    ? null
    : `This task was already there, and this call did not change ${joinOr(parts)}. To change that, stop the task with tasks_stop, then create it again.`;
}

type Part = boolean | number | string | null;

function isChanged(kept: Part, asked: Part | undefined): boolean {
  return asked !== undefined && asked !== kept;
}

function toSortedText(actions: readonly string[] | null | undefined): string | null {
  return actions?.toSorted().join('\n') ?? null;
}

function joinOr(parts: readonly string[]): string {
  const last = parts.at(-1) ?? '';

  return parts.length === 1 ? last : `${parts.slice(0, -1).join(', ')} or ${last}`;
}
