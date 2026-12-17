import { z } from 'zod';

export const toolsField = z.array(z.string(), {
  error: 'set tools to a list of tool names, or leave it out',
});
