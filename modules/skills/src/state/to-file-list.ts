import type { SkillFile } from '../types.ts';

export function toFileList(files: Readonly<Record<string, string>>): readonly SkillFile[] {
  return Object.entries(files).map(([path, text]) => ({ path, text }));
}
