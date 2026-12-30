import { match } from 'ts-pattern';
import type { AgentRefusal } from '../schema/constants.ts';

export function describeAgentRefusal(refusal: AgentRefusal, ownerName: string): string {
  return match(refusal)
    .with({ kind: 'only-owner' }, () => `This is for ${ownerName} alone to do.`)
    .with({ kind: 'unknown-requester' }, () => 'Only an active agent can ask for a new one.')
    .with(
      { kind: 'unknown-accounts' },
      (selection) =>
        `You can't give these accounts: ${selection.unknown.join(', ')}. ${describeAvailable(selection.available)}`,
    )
    .with(
      { kind: 'unknown-skills' },
      (selection) =>
        `You can't give these skills: ${selection.unknown.join(', ')}. ${describeAvailable(selection.available)}`,
    )
    .with({ kind: 'invalid-places' }, (invalid) => invalid.sentence)
    .with({ kind: 'name-taken' }, () => 'That name is in use. Choose another.')
    .with({ kind: 'unknown-tools' }, (unknown) =>
      unknown.available.length === 0
        ? `You can't give ${unknown.tools.join(', ')}, or any other tool. Use an empty list.`
        : `You can't give ${unknown.tools.join(', ')}. Ask only for: ${unknown.available.join(', ')}.`,
    )
    .with(
      { kind: 'needs-shared-memory' },
      (needs) =>
        `These need shared memory: ${needs.tools.join(', ')}. Ask for shared memory, or leave them out.`,
    )
    .with(
      { kind: 'beyond-your-access' },
      (beyond) => `You can't give a tool that you may not use: ${beyond.tools.join(', ')}.`,
    )
    .with(
      { kind: 'no-shared-memory' },
      () => "You can't give shared memory, because you don't have it.",
    )
    .with({ kind: 'missing' }, () => 'No agent has that ID.')
    .with({ kind: 'retired' }, () => 'The agent is retired.')
    .with({ kind: 'unreadable' }, () => "The agent's settings can't be read.")
    .with({ kind: 'keeps-default' }, () => 'Choose another default agent before retiring this one.')
    .with({ kind: 'unavailable' }, () => 'Choose an active agent from the agent list.')
    .with(
      { kind: 'stale' },
      (stale) => `The agent is now at version ${String(stale.current)}. Read it again.`,
    )
    .with({ kind: 'unchanged' }, () => 'The agent already has these settings.')
    .exhaustive();
}

function describeAvailable(available: readonly string[]): string {
  return available.length === 0 ? 'Use an empty list.' : `Choose from ${available.join(', ')}.`;
}
