// The v2 operations a v1 ask or deny holds besides the ones its v1 tools became, where v2 split a
// tool's work off or gave its effect's work a new operation. Only a hold takes them. An allow takes
// those of V1_TOOL_ALLOWS_TOO alone.
export interface HeldToo {
  readonly operations: readonly string[];
  readonly reason: string;
}

// by the v2 operation a v1 tool became, once the rule's tools and effects matched it
export const V1_TOOL_HOLDS_TOO: ReadonlyMap<string, HeldToo> = new Map([
  [
    'memory.edit',
    {
      operations: ['memory.move-topic'],
      reason: 'v1 judged a move to another topic by a rule on memory.edit too',
    },
  ],
  [
    'threads.read',
    {
      operations: ['agent.read-results'],
      reason: "v1's log.read showed what tools returned too",
    },
  ],
  [
    'moments.edit',
    { operations: ['moments.reflect'], reason: "v1's moment.edit wrote a reflection too" },
  ],
  [
    'moments.retire',
    { operations: ['moments.restore'], reason: "v1's moment.retire restored a retired moment too" },
  ],
  [
    'notebook.find',
    { operations: ['notebook.list'], reason: "v1's notebook.find listed notes without a query" },
  ],
  [
    'places.block',
    { operations: ['places.remove'], reason: "v1's place.narrow took a place off the list too" },
  ],
  [
    'skills.retire',
    { operations: ['skills.restore'], reason: "v1's skill.retire restored a retired skill too" },
  ],
  [
    'tasks.create',
    { operations: ['tasks.change'], reason: "v1's task.define changed a task's definition too" },
  ],
  [
    'tasks.list',
    {
      operations: ['tasks.read', 'tasks.runs'],
      reason: 'v1 listed the definitions and the runs of tasks with tools of their own',
    },
  ],
  [
    'screens.retire',
    { operations: ['screens.restore'], reason: "v1's widget.retire restored a retired one too" },
  ],
]);

// The v2 operations a v1 allow has to name besides the ones its v1 tools became, by what a tool became.
// v2 counts each change to a skill as a write too, and an allow has to name every effect of a call, so
// these allow a plain write as well, which v1's didn't. v1's skill.retire restored a skill too.
export const V1_TOOL_ALLOWS_TOO: ReadonlyMap<string, readonly string[]> = new Map([
  ['moments.edit', ['moments.reflect']],
  ['moments.retire', ['moments.restore']],
  ['skills.edit', ['skills.write']],
  ['skills.retire', ['skills.restore', 'skills.write']],
  ['screens.retire', ['screens.restore']],
]);

// by the v1 effect an effects-only hold lists
export const V1_EFFECT_HOLDS_TOO: ReadonlyMap<string, HeldToo> = new Map([
  [
    'memory_write',
    {
      operations: ['memory.restore', 'moments.unlink'],
      reason:
        'v2 can restore a retired memory and unlink a memory from a moment, though no v1 tool could',
    },
  ],
  [
    'schedule',
    {
      operations: ['time.skip', 'time.postpone'],
      reason: "v2 can skip or move a task's next time, though no v1 tool could",
    },
  ],
]);
