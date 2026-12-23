interface NamedAction {
  readonly operation: string;
  readonly effects: readonly string[];
}

// Whether a list of the distribution's names the action, by its operation or by one of its effects.
export function isNamed(names: readonly string[], action: NamedAction): boolean {
  return [action.operation, ...action.effects].some((name) => names.includes(name));
}
