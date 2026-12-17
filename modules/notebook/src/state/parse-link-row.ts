import type { SqlRow } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { LINK_TYPES } from '../constants.ts';
import type { LinkRow, LinkType } from '../types.ts';
import { parseColumn } from './parse-column.ts';

const TABLE = 'notebook_links';

export function parseLinkRow(row: SqlRow): LinkRow {
  const targetKind = parseColumn(row, TABLE, 'target_kind', 'text');
  const type = parseColumn(row, TABLE, 'type', 'text');

  invariant(
    targetKind === 'note' || targetKind === 'event',
    'notebook_links.target_kind is unknown',
  );

  invariant(isLinkType(type), 'notebook_links.type is unknown');

  return {
    link_id: parseColumn(row, TABLE, 'link_id', 'text'),
    from_note_id: parseColumn(row, TABLE, 'from_note_id', 'text'),
    target_kind: targetKind,
    target_id: parseColumn(row, TABLE, 'target_id', 'text'),
    type,
    at_ms: parseColumn(row, TABLE, 'at_ms', 'integer'),
    copied_from: parseColumn(row, TABLE, 'copied_from', 'text?'),
    target_note_id: parseColumn(row, TABLE, 'target_note_id', 'text?'),
  };
}

const LINK_TYPE_NAMES: readonly string[] = LINK_TYPES;

function isLinkType(value: string): value is LinkType {
  return LINK_TYPE_NAMES.includes(value);
}
