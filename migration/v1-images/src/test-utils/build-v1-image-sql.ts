export interface V1ImageRow {
  readonly imageID: string;
  readonly uuid: string;

  // the tool result that holds the picture as its first attachment
  readonly sequence: number;
  readonly parentID?: string;
  readonly source: 'draw' | 'file' | 'photo';
  readonly sourceSequence?: number;
  readonly isPinned?: boolean;
  readonly size: string;
}

// v1's images table, created only when missing, then one row for each image, for a v1 source fixture
// to write. The tool result of each is the fixture's to write.
export function buildV1ImageSQL(rows: readonly V1ImageRow[]): readonly string[] {
  return [
    `create table if not exists images (
      image_id text primary key, uuid text not null unique, sequence integer not null,
      position integer not null, parent_id text, source text not null, source_seq integer,
      is_pinned integer not null default 0, profile text, model text, media_type text not null,
      size text not null, byte_count integer not null, created_at integer not null
    )`,
    ...rows.map((row) => {
      const isDrawn = row.source === 'draw';
      const profile = isDrawn ? 'studio' : undefined;
      const model = isDrawn ? 'studio-1' : undefined;

      const values = [
        formatText(row.imageID),
        formatText(row.uuid),
        String(row.sequence),
        '0',
        formatText(row.parentID),
        formatText(row.source),
        row.sourceSequence === undefined ? 'null' : String(row.sourceSequence),
        row.isPinned === true ? '1' : '0',
        formatText(profile),
        formatText(model),
        "'image/png'",
        formatText(row.size),
        '0',
        String(row.sequence * 1000),
      ];

      return `insert into images values (${values.join(', ')})`;
    }),
  ];
}

function formatText(text: string | undefined): string {
  return text === undefined ? 'null' : `'${text}'`;
}
