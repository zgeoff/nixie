import { z } from 'zod';

const trashSchema = z.strictObject({ trashed: z.literal(true) });

export function canTrashFakeFile(body: unknown, canTrash: boolean): boolean {
  return canTrash && trashSchema.safeParse(body).success;
}
