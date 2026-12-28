import { match } from 'ts-pattern';
import type { PermittedTool } from '../types.ts';

// Who asks for tools or memory for an agent. agent: an agent asking, which gives no more than it
// holds. ownOperations is null for one whose limit the registry doesn't keep.
export type Requester =
  | { readonly kind: 'owner' }
  | {
      readonly kind: 'agent';
      readonly mayUse: (operation: string) => boolean;
      readonly ownOperations: readonly string[] | null;
      readonly hasSharedMemory: boolean;
    }
  | { readonly kind: 'unknown' };

interface GrantRequest {
  // tool names
  readonly tools: readonly string[];
  readonly memory: boolean;
  readonly permitted: readonly PermittedTool[];
  readonly requester: Requester;
}

export type PickedGrant =
  | { readonly kind: 'granted'; readonly operations: readonly string[] }
  | { readonly kind: 'unknown-requester' }
  | {
      readonly kind: 'unknown-tools';
      readonly tools: readonly string[];
      readonly available: readonly string[];
    }
  | { readonly kind: 'beyond-your-access'; readonly tools: readonly string[] }
  | { readonly kind: 'no-shared-memory' };

// The operations behind the tools asked for, each permitted and within what the requester holds.
export function pickGrant(request: GrantRequest): PickedGrant {
  const requester = request.requester;

  if (requester.kind === 'unknown') {
    return { kind: 'unknown-requester' };
  }

  const byName = new Map(request.permitted.map((tool) => [tool.toolName, tool.operation]));

  const names = [...new Set(request.tools)];
  const unknown = names.filter((name) => !byName.has(name));

  if (unknown.length > 0) {
    return { kind: 'unknown-tools', tools: unknown, available: [...byName.keys()].toSorted() };
  }

  const asked = names.flatMap((name) => {
    const operation = byName.get(name);

    return operation === undefined ? [] : [{ name, operation }];
  });

  return match(requester)
    .returnType<PickedGrant>()
    .with({ kind: 'owner' }, () => toGranted(asked))
    .with({ kind: 'agent' }, (agent) => {
      const beyond = asked.filter(
        (tool) =>
          !agent.mayUse(tool.operation) ||
          (agent.ownOperations !== null && !agent.ownOperations.includes(tool.operation)),
      );

      if (beyond.length > 0) {
        return { kind: 'beyond-your-access', tools: beyond.map((tool) => tool.name) };
      }

      return request.memory && !agent.hasSharedMemory
        ? { kind: 'no-shared-memory' }
        : toGranted(asked);
    })
    .exhaustive();
}

function toGranted(asked: readonly { readonly operation: string }[]): PickedGrant {
  return { kind: 'granted', operations: asked.map((tool) => tool.operation).toSorted() };
}
