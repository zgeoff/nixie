import type { ConversionContext } from '../types.ts';

// grant: the fields let an action run (an allow, or an except block of an ask or a deny), so a part
// v2 can't hold must narrow them; hold: the fields stop an action, so a part v2 can't hold may only
// broaden them.
export type FieldsRole = 'grant' | 'hold';

// Which actions the fields can meet: a task's only, a task's or the conversation's, or the
// conversation's only.
export type ActionScope = 'task' | 'any' | 'conversation';

// How to read one rule's or except block's match fields.
export interface FieldsReading {
  readonly role: FieldsRole;

  // the match of a whole allow, and not of an except block
  readonly isAllow: boolean;
  readonly scope: ActionScope;
  readonly context: ConversionContext;

  // the operations to leave out because nixie asks before them, each with the reason
  readonly asked: ReadonlyMap<string, string>;
}
