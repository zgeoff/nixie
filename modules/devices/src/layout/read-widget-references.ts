import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import { z } from 'zod';

interface Placement {
  device: string;
  region: string;
  layout: string | null;
}

export async function readWidgetReferences(
  db: Kysely<unknown>,
  instance: string,
  nowMs: number,
): Promise<Placement[]> {
  const result = await sql`with recursive placements(device,region,layout,seq) as (
    select device_id,region,null,shown_sequence from device_regions
    union all
    select saved.device_id,json_extract(item.value,'$.region'),saved.name,json_extract(item.value,'$.shownSequence')
      from device_saved_layouts saved, json_each(saved.regions) item
    union all
    select p.device,p.region,p.layout,json_extract(r.payload,'$.previous')
      from placements p join records r on r.sequence=p.seq
      where p.layout is null and json_extract(r.payload,'$.previous') < p.seq
  )
  select distinct device,region,layout from placements p join records r on r.sequence=p.seq
  where r.kind='device.region_shown' and json_extract(r.payload,'$.instance')=${instance}
    and (json_extract(r.payload,'$.until') is null or json_extract(r.payload,'$.until') > ${nowMs})
  order by device,region,layout`.execute(db);

  return z
    .array(z.object({ device: z.string(), region: z.string(), layout: z.string().nullable() }))
    .parse(result.rows);
}
