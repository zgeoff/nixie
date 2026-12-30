import type { UseLimit } from '@heynixie/kernel';
import type { AgentsParts } from '../operations/types.ts';
import type { AgentBody } from '../schema/agent-body-schema.ts';
import type { AgentRefusal } from '../schema/constants.ts';
import type { AgentsReadTx } from '../state/types.ts';
import { readAccountSelection } from './read-account-selection.ts';

type Settings = Pick<AgentBody, 'accounts' | 'skills' | 'places'>;

type Plan =
  | { readonly kind: 'planned'; readonly settings: Settings }
  | { readonly kind: 'refused'; readonly refusal: AgentRefusal };

interface SettingsRequest {
  readonly accounts?: readonly string[] | undefined;
  readonly skills?: readonly string[] | undefined;
  readonly places?: readonly string[] | undefined;
  readonly onlyUses: readonly UseLimit[];
}

export async function readAgentSettings(
  tx: AgentsReadTx,
  parts: AgentsParts,
  request: SettingsRequest,
): Promise<Plan> {
  const accounts =
    request.accounts === undefined
      ? undefined
      : await readAccountSelection(
          tx.wired,
          parts.options.accounts,
          request.accounts,
          request.onlyUses,
        );

  if (accounts?.kind === 'unknown-accounts') {
    return { kind: 'refused', refusal: accounts };
  }

  const skills = request.skills === undefined ? undefined : [...new Set(request.skills)];

  if (skills !== undefined) {
    const picked = await parts.options.pickSkills(tx.wired, skills);

    if (picked.kind === 'unknown') {
      return {
        kind: 'refused',
        refusal: { kind: 'unknown-skills', unknown: picked.unknown, available: picked.skills },
      };
    }
  }

  const places =
    request.places === undefined ? undefined : parts.options.parsePlaces(request.places);

  if (places?.kind === 'invalid') {
    return { kind: 'refused', refusal: { kind: 'invalid-places', sentence: places.sentence } };
  }

  return {
    kind: 'planned',
    settings: {
      ...(accounts === undefined ? {} : { accounts: accounts.accounts }),
      ...(skills === undefined ? {} : { skills }),
      ...(places === undefined ? {} : { places: places.places }),
    },
  };
}
