import { field } from '@heynixie/kernel';

export const triggerIDField = field
  .id('threads.wait')
  .describe('The trigger whose next time changes, as triggers_list gives it.');
