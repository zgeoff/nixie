import { toBroughtReach } from '@heynixie/kernel';
import type { SettingFacts } from '../definition/types.ts';
import type { WholeDefinition } from '../state/stored-definition.ts';
import type { TaskAction } from '../types.ts';
import type { Holdings } from './pick-held-by-both.ts';

// What a new task has before the call names anything, and what the call names, as far as a thread's own
// tools say nothing of it.
export interface AskedOfThread {
  readonly accounts: WholeDefinition['accounts'];
  readonly places: readonly string[];
  readonly skills: readonly string[];
}

// What a thread that is no task's may give a task, by the names it was not given, or null when it
// lacks nothing that a task may hold. Its places are the user's to grant, on a card.
export function pickThreadHolds(
  withheld: readonly string[],
  asked: AskedOfThread,
  facts: Pick<SettingFacts, 'tools' | 'triggers' | 'settingTools'>,
): Holdings | null {
  const lacks = new Set(withheld);

  // The column names all the tools of one bringer at once.
  const given = facts.tools.filter(
    (tool) =>
      !lacks.has(tool.operation) &&
      (tool.broughtBy === null || !lacks.has(toBroughtReach(tool.broughtBy))),
  );

  const triggers = facts.triggers.filter((trigger) => !lacks.has(trigger));
  const settingTools = facts.settingTools;
  const hasMemory = !settingTools.memoryReads.some((name) => lacks.has(name));
  const hasSkills = !settingTools.skillReads.some((name) => lacks.has(name));

  const isWhole =
    given.length === facts.tools.length &&
    triggers.length === facts.triggers.length &&
    hasMemory &&
    hasSkills;

  if (isWhole) {
    return null;
  }

  // A tool that nixie can't run yet is in no thread's column, so the names never tell that the thread
  // lacks it. A task would keep it for the day nixie can.
  const tools = given.filter((tool) => tool.canRun);

  return {
    actions: [
      ...tools.map((tool): TaskAction => ({
        name: tool.operation,
        source: tool.broughtBy === null ? 'nixie' : 'server',
      })),
      ...triggers.map((name): TaskAction => ({ name, source: 'trigger' })),
    ],
    places: [...asked.places],
    skills: hasSkills ? [...asked.skills] : [],
    accounts: [...asked.accounts],
    context: { persona: true, memory: hasMemory },
  };
}
