export interface Restart {
  readonly version: string;
  readonly previousVersion: string;
  readonly previousTools: readonly string[];
  readonly tools: readonly string[];
  readonly isPersonaUpdated: boolean;
}

// v1's sentence for a start on another version, with what the start changed for the model.
export function renderRestart(restart: Restart): string {
  const added = restart.tools.filter((name) => !restart.previousTools.includes(name));
  const removed = restart.previousTools.filter((name) => !restart.tools.includes(name));

  const changes = [
    ...(added.length === 0 ? [] : [`new tools: ${added.toSorted().join(', ')}`]),
    ...(removed.length === 0 ? [] : [`removed tools: ${removed.toSorted().join(', ')}`]),
    ...(restart.isPersonaUpdated ? ['persona updated'] : []),
  ];

  const restarted = `nixie restarted on version ${restart.version} (was ${restart.previousVersion}).`;

  return changes.length === 0
    ? restarted
    : `${restarted}\n  Changed for you: ${changes.join('; ')}.`;
}
