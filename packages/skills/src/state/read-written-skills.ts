import type { WriteTx } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import { checkSkillFolder } from '../definitions/check-skill-folder.ts';
import type { Skill } from '../types.ts';

export interface WrittenSkill {
  readonly skill: Skill;
  readonly state: 'active' | 'retired';
}

// The skills the assistant wrote, each opened from its sealed event and checked as a folder skill
// is. A version that no longer opens or passes leaves its skill out.
export function readWrittenSkills(tx: WriteTx): readonly WrittenSkill[] {
  const rows = tx.all('SELECT name, written_event_id, state FROM skills_written ORDER BY name');

  return rows.flatMap((row) => {
    const name = String(row['name']);
    const opened = tx.readPayload(String(row['written_event_id']));
    const files = opened.kind === 'present' ? opened.payload['files'] : undefined;

    if (!isRecord(files)) {
      return [];
    }

    const encoder = new TextEncoder();

    const bytes = new Map(
      Object.entries(files).flatMap(([path, text]) =>
        typeof text === 'string' ? [[path, encoder.encode(text)] as const] : [],
      ),
    );

    const checked = checkSkillFolder(name, bytes, {});

    return checked.skill === null
      ? []
      : [{ skill: checked.skill, state: row['state'] === 'retired' ? 'retired' : 'active' }];
  });
}
