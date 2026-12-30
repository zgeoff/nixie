interface NamedAgent {
  readonly id: string;
  readonly name: string;
}

// Which other agents joined, left or took another name, or null when none did.
export function renderAgentChange(
  before: readonly NamedAgent[],
  now: readonly NamedAgent[],
): string | null {
  const names = new Map(before.map((agent) => [agent.id, agent.name]));
  const current = new Set(now.map((agent) => agent.id));

  const joined = now.filter((agent) => !names.has(agent.id));
  const left = before.filter((agent) => !current.has(agent.id));

  const renamed = now.flatMap((agent) => {
    const previous = names.get(agent.id);

    return previous === undefined || previous === agent.name
      ? []
      : [`${previous} is now called ${agent.name}.`];
  });

  const parts = [
    ...renamed,
    ...(joined.length === 0 ? [] : [`${formatNames(joined)} joined this thread.`]),
    ...(left.length === 0 ? [] : [`${formatNames(left)} left this thread.`]),
    ...(joined.length === 0 && left.length === 0 ? [] : [renderOtherAgents(now)]),
  ];

  return parts.length === 0 ? null : parts.join(' ');
}

// Who else takes part, in one sentence.
export function renderOtherAgents(agents: readonly NamedAgent[]): string {
  if (agents.length === 0) {
    return 'No other agents are in this thread.';
  }

  return agents.length === 1
    ? `The other agent in this thread is ${formatNames(agents)}.`
    : `The other agents in this thread are ${formatNames(agents)}.`;
}

function formatNames(agents: readonly NamedAgent[]): string {
  return new Intl.ListFormat('en').format(agents.map((agent) => agent.name));
}
