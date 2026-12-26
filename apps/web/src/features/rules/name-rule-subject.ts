import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';
import { formatRuleSubject } from './format-rule-subject.ts';

// A rule a ruling credits, by its name in Rules, retired rules included. Every credit on the page
// shares one list.
export async function nameRuleSubject(subject: SubjectRef, read: ReadAct): Promise<string> {
  const rules = await read('rules.list', { state: 'any' });

  return formatRuleSubject(rules, subject.id);
}
