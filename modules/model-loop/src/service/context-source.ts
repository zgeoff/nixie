import type { GateDecision, GateQuery } from '@heynixie/agent';
import { useKey } from '@heynixie/kernel';
import type { PrepareContext, Scope, ServiceUse, UseBinding } from '@heynixie/kernel';
import { attachKey } from './attach-key.ts';
import type { Attachable } from './attach-key.ts';
import { AGENT_SERVICE } from './constants.ts';
import { createAttachment } from './create-attachment.ts';
import type { ReadContext } from './types.ts';

type AgentUse<S extends Scope> = ServiceUse<typeof AGENT_SERVICE, S> & Attachable;

// Gives every turn of every model thread words from the feature's own store, such as the memories
// that match what was asked.
export function contextSource<S extends Scope>(read: ReadContext<S>): AgentUse<S> {
  const attachment = createAttachment<UseBinding<S>>();

  return {
    service: AGENT_SERVICE,
    [useKey]: { bind: attachment.bind },
    [attachKey]: {
      attach: attachment.attach,
      context: (query, signal) => read(query, { signal, read: makeRead(attachment) }),
    },
  };
}

// Asked before each tool use, and may stop it with words the model reads first, such as a skill.
export function instructionGate<S extends Scope>(
  decide: (
    query: GateQuery,
    context: Pick<PrepareContext<S>, 'read' | 'signal'>,
  ) => Promise<GateDecision>,
): AgentUse<S> {
  const attachment = createAttachment<UseBinding<S>>();

  return {
    service: AGENT_SERVICE,
    [useKey]: { bind: attachment.bind },
    [attachKey]: {
      attach: attachment.attach,
      gate: (query, signal) => decide(query, { signal, read: makeRead(attachment) }),
    },
  };
}

function makeRead<S extends Scope>(
  attachment: ReturnType<typeof createAttachment<UseBinding<S>>>,
): PrepareContext<S>['read'] {
  return (work) =>
    attachment.readPorts().read((wired) => work(attachment.readBinding().enterRead(wired)));
}
