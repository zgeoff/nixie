import type { AgentPorts } from './attach-key.ts';

// Holds what a running host gives a use: the feature it runs as, and the service's ports.
export function createAttachment<Binding extends object>() {
  const held: { binding: Binding | null; ports: AgentPorts | null } = {
    binding: null,
    ports: null,
  };

  return {
    bind: (binding: Binding) => {
      held.binding = binding;

      return () => {
        held.binding = null;
      };
    },
    attach: (ports: AgentPorts) => {
      held.ports = ports;

      return () => {
        held.ports = null;
      };
    },
    readBinding: () => readInstalled(held.binding),
    readPorts: () => readInstalled(held.ports),
  };
}

const NOT_INSTALLED =
  "this agent use is not installed: list it in the feature's uses, and turn on agent() in the plan";

function readInstalled<Part>(part: Part | null): Part {
  if (part === null) {
    throw new Error(NOT_INSTALLED);
  }

  return part;
}
