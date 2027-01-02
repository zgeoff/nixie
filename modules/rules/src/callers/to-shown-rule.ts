import type { Callers, MatchFields, RuleBody, RuleInput, ShownMatchFields } from '../types.ts';
import { UNKNOWN_ACTOR_PREFIX } from './constants.ts';

// A saved rule as a person or an agent reads it, which they can write back. An actor that is neither
// an agent's nor another known caller's reads as unknown.
export function toShownRule(body: RuleBody, callers: Callers): RuleInput {
  const toShownBlock = (block: MatchFields): ShownMatchFields => {
    const { actors, ...fields } = block;
    const agents: string[] = [];
    const system: string[] = [];

    for (const actorID of actors ?? []) {
      const agent = callers.agents.find((one) => one.actorID === actorID);

      if (agent !== undefined) {
        agents.push(agent.id);
        continue;
      }

      const caller = callers.system.find((one) => one.actorID === actorID);
      const isWorker = caller === undefined && callers.workerIDs?.has(actorID) === true;

      system.push(caller?.name ?? (isWorker ? actorID : `${UNKNOWN_ACTOR_PREFIX}${actorID}`));
    }

    return {
      ...fields,
      ...(agents.length === 0 ? {} : { agents }),
      ...(system.length === 0 ? {} : { system }),
    };
  };

  const {
    needsReview: _needsReview,
    implicitEffects: _implicitEffects,
    name,
    ruling,
    except,
    expiresAtMs,
    condition,
    note,
    ...block
  } = body;

  return {
    name,
    ruling,
    ...toShownBlock(block),
    ...(except === undefined ? {} : { except: except.map((one) => toShownBlock(one)) }),
    ...(expiresAtMs === undefined ? {} : { expiresAtMs }),
    ...(condition === undefined ? {} : { condition }),
    ...(note === undefined ? {} : { note }),
  };
}
