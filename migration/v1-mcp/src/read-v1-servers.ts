import type { V1Source } from '@heynixie/v1-import/extension';
import { z } from 'zod';

const serverRow = z.object({
  server_id: z.string().min(1),
  state: z.enum(['held', 'added', 'removed']),
  url: z.string().nullable(),
  client_id: z.string().nullable(),
  scope: z.string().nullable(),
  private_range: z.string().nullable(),
  changed_at: z.int().nullable(),
});

export type V1ServerRow = z.output<typeof serverRow>;

// Reads v1's servers, each with when it changed last. Throws when a row breaks v1's schema, which
// only a damaged source can hold.
export function readV1Servers(source: V1Source): readonly V1ServerRow[] {
  return z.array(serverRow).parse(
    source.all(
      `select server_id, state, url, client_id, scope, private_range,
        (select recorded_at from records where sequence = updated_sequence) as changed_at
        from mcp_servers order by server_id`,
    ),
  );
}
