// The skill tools that a task run holds when its definition or its start lists skills. The write
// and vendor tools stay with the conversation, so a task run reads and reloads skills and writes
// none.
export const jobSkillToolNames: readonly string[] = [
  'skill.read',
  'skill.reload',
  'skill.reload_all',
];
