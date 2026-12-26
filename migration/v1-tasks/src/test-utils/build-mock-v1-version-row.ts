import type { V1VersionRow } from '../types';

// The version of a digest definition with no instructions file, with the given fields in place.
export function buildMockV1VersionRow(fields: Partial<V1VersionRow> = {}): V1VersionRow {
  return {
    definition_hash: 'h1',
    definition_id: 'digest',
    form: '{"name":"Digest","brief":"Sum up the mail.","report":"wake"}',
    files: '{}',
    ...fields,
  };
}
