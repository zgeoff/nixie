interface NamedAgent {
  readonly id: string;
  readonly name: string;
}

// Which other agents joined, left, joined again or took another name, or null when none did. One that
// left and one that joined under the same name are the same agent, back under a new ID.
export function renderAgentChange(
  before: readonly NamedAgent[],
  now: readonly NamedAgent[],
): string | null {
  const names = new Map(before.map((agent) => [agent.id, agent.name]));
  const current = new Set(now.map((agent) => agent.id));

  const added = now.filter((agent) => !names.has(agent.id));
  const gone = before.filter((agent) => !current.has(agent.id));

  const addedNames = new Set(added.map((agent) => agent.name));
  const goneNames = new Set(gone.map((agent) => agent.name));

  const rejoined = added.filter((agent) => goneNames.has(agent.name));
  const joined = added.filter((agent) => !goneNames.has(agent.name));
  const left = gone.filter((agent) => !addedNames.has(agent.name));

  const renamed = now.flatMap((agent) => {
    const previous = names.get(agent.id);

    return previous === undefined || previous === agent.name
      ? []
      : [`${previous} is now called ${agent.name}.`];
  });

  const parts = [
    ...renamed,
    ...rejoined.map(
      (agent) =>
        `${agent.name} left this thread and joined again, without what it read here before.`,
    ),
    ...(joined.length === 0 ? [] : [`${formatNames(joined)} joined this thread.`]),
    ...(left.length === 0 ? [] : [`${formatNames(left)} left this thread.`]),
    ...(joined.length === 0 && left.length === 0 ? [] : [renderOtherAgents(now)]),
  ];

  return parts.length === 0 ? null : parts.join(' ');
}

// Who else takes part, in one sentence.
export function renderOtherAgents(others: readonly NamedAgent[]): string {
  if (others.length === 0) {
    return 'No other agents are in this thread.';
  }

  return others.length === 1
    ? `The other agent in this thread is ${formatNames(others)}.`
    : `The other agents in this thread are ${formatNames(others)}.`;
}

function formatNames(named: readonly NamedAgent[]): string {
  return new Intl.ListFormat('en').format(named.map((agent) => agent.name));
}
