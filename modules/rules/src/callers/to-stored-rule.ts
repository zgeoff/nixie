import type { Callers, MatchFields, RuleBody, RuleInput, ShownMatchFields } from '../types.ts';
import { FEATURE_ACTOR_PREFIX } from './constants.ts';

export interface UnknownCallers {
  readonly agents: readonly string[];
  readonly system: readonly string[];
}

export interface StoredRuleInput {
  readonly body: RuleBody;

  // what names no caller; a body with any of these is never saved
  readonly unknown: UnknownCallers;
}

// A written rule as it is saved, with each caller by its actor ID. An unknown name stays as written,
// so the words of a card that will be refused can still be drawn.
export function toStoredRule(input: RuleInput, callers: Callers): StoredRuleInput {
  const agents = new Set<string>();
  const system = new Set<string>();

  const toStoredBlock = (block: ShownMatchFields): MatchFields => {
    const { agents: named, system: others, ...fields } = block;

    const actors = [
      ...(named ?? []).map((id) => {
        const agent = callers.agents.find((one) => one.id === id || one.agentID === id);

        if (agent === undefined) {
          agents.add(id);
        }

        return agent?.actorID ?? id;
      }),
      ...(others ?? []).map((name) => {
        const caller = callers.system.find((one) => one.name === name);

        if (caller === undefined && !name.startsWith(FEATURE_ACTOR_PREFIX)) {
          system.add(name);
        }

        return caller?.actorID ?? name;
      }),
    ];

    return actors.length === 0 ? fields : { ...fields, actors: [...new Set(actors)] };
  };

  const { name, ruling, except, expiresAtMs, condition, note, ...block } = input;

  const body: RuleBody = {
    name,
    ruling,
    ...toStoredBlock(block),
    ...(except === undefined ? {} : { except: except.map((one) => toStoredBlock(one)) }),
    ...(expiresAtMs === undefined ? {} : { expiresAtMs }),
    ...(condition === undefined ? {} : { condition }),
    ...(note === undefined ? {} : { note }),
  };

  return { body, unknown: { agents: [...agents], system: [...system] } };
}
