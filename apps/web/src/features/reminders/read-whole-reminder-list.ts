import type { InputOf, OutputOf } from '@heynixie/contract';
import { runRead } from '../../system/act/run-read.ts';
import type { NixieClient } from '../../system/types.ts';

// Reads every reminder on the list, a page after another. A reminder set in between moves none of
// the others, so none comes twice.
export async function readWholeReminderList(
  nixie: NixieClient,
): Promise<OutputOf<'reminders.list'>['reminders']> {
  const reminders: OutputOf<'reminders.list'>['reminders'][number][] = [];
  let after: number | null = null;

  do {
    const input: InputOf<'reminders.list'> = after === null ? {} : { after };

    const page: OutputOf<'reminders.list'> = await runRead(nixie, 'reminders.list', input);

    reminders.push(...page.reminders);

    after = page.next;
  } while (after !== null);

  return reminders;
}
