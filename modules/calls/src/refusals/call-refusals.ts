import { match } from 'ts-pattern';
import { z } from 'zod';

export const speechProblem = z.object({ kind: z.string(), message: z.string() });

// Every reason that an operation of calls gives.
export const CALL_REFUSALS = {
  notConnected: z.object({
    kind: z.literal('not-connected'),
    unavailable: speechProblem.optional(),
  }),
  callRunning: buildBareRefusal('call-running'),
  doNotDisturb: buildBareRefusal('do-not-disturb'),
  noBrowser: buildBareRefusal('no-browser'),
  notFound: buildBareRefusal('not-found'),
  ringOver: buildBareRefusal('ring-over'),
  answered: buildBareRefusal('answered'),
  locked: buildBareRefusal('locked'),
  otherTab: buildBareRefusal('other-tab'),
  ended: buildBareRefusal('ended'),
  noVoice: buildBareRefusal('no-voice'),
  unsupported: buildBareRefusal('unsupported'),
  unknownThread: buildBareRefusal('unknown-thread'),
  noAgent: buildBareRefusal('no-agent'),
  chooseAgent: buildAgentsRefusal('choose-agent'),
  unknownAgent: buildAgentsRefusal('unknown-agent'),
  noThread: buildBareRefusal('no-thread'),
} as const;

type Refusals = typeof CALL_REFUSALS;

export type CallRefusal = {
  readonly [Key in keyof Refusals]: z.infer<Refusals[Key]>;
}[keyof Refusals];

export function describeCallRefusal(refusal: CallRefusal): string {
  return match(refusal)
    .with(
      { kind: 'not-connected' },
      (blocked) =>
        blocked.unavailable?.message ??
        'Choose a connected account in Call settings and allow live speech on it.',
    )
    .with({ kind: 'call-running' }, () => 'A call is already going on or ringing.')
    .with(
      { kind: 'do-not-disturb' },
      () => 'Do not disturb is on. Send a notice with notifications_send instead.',
    )
    .with(
      { kind: 'no-browser' },
      () => 'No browser has notices on, so nothing can ring. Send a message instead.',
    )
    .with({ kind: 'not-found' }, () => 'There is no such call.')
    .with({ kind: 'ring-over' }, () => 'This ring is over.')
    .with({ kind: 'answered' }, () => 'This call was answered already.')
    .with({ kind: 'locked' }, () => 'Unlock this browser first. It carries no live call.')
    .with({ kind: 'other-tab' }, () => 'Another tab or browser carries this call.')
    .with({ kind: 'ended' }, () => 'This call has ended.')
    .with({ kind: 'unsupported' }, () => 'Choose an account that supports live speech.')
    .with({ kind: 'no-voice' }, () => 'The speech service has no such voice.')
    .with({ kind: 'unknown-thread' }, () => 'There is no such thread. Pick another thread to call.')
    .with({ kind: 'no-agent' }, () => 'No agent is in that thread. Add one to it, then call.')
    .with(
      { kind: 'choose-agent' },
      (choice) =>
        `Several agents are in that thread. Pass one of them as agentID: ${formatAgents(choice.agents)}.`,
    )
    .with(
      { kind: 'unknown-agent' },
      (choice) =>
        `That agent is not in that thread. Pass one of the agents there as agentID: ${formatAgents(choice.agents)}.`,
    )
    .with(
      { kind: 'no-thread' },
      () => 'A call belongs to a thread. Ring from a thread you take part in.',
    )
    .exhaustive();
}

function formatAgents(agents: readonly { readonly agentID: string; readonly name: string }[]) {
  return agents.map((agent) => `${agent.name} (${agent.agentID})`).join(', ');
}

function buildAgentsRefusal<const Kind extends string>(kind: Kind) {
  const agent = z.object({ agentID: z.string(), name: z.string() });

  return z.object({ kind: z.literal(kind), agents: z.array(agent).readonly() });
}

function buildBareRefusal<const Kind extends string>(kind: Kind) {
  return z.object({ kind: z.literal(kind) });
}
