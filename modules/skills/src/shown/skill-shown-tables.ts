import type { CheckedTables } from '@heynixie/db/migration';

// One mark that a context was shown a skill version.
interface SkillShownRow {
  // a session key, or a worker's tool run ID
  readonly context_key: string;
  readonly skill_hash: string;
  readonly thread: string;

  // null for a call in no step, such as a worker's
  readonly step_key: string | null;
  readonly generation: number | null;

  // the tool_result record that delivered the body
  readonly result_sequence: number;
}

// mapped types, because Kysely's table map needs the index signature an interface lacks
export type SkillShownTables = CheckedTables<Readonly<{ skill_shown: SkillShownRow }>>;
