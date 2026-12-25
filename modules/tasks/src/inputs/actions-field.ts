import { z } from 'zod';

export const actionsField = z.array(z.string(), {
  error: 'set actions to a list of tools, areas or triggers, or leave it out',
});
