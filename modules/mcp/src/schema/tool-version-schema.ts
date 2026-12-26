import { z } from 'zod';

export const toolVersionSchema = z.templateLiteral([z.string(), '-', z.string()]);
