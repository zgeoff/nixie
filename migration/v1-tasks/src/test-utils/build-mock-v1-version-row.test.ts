import { expect, test } from 'bun:test';
import { buildMockV1VersionRow } from './build-mock-v1-version-row';

test('it builds a digest version with the given fields in place', () => {
  expect(buildMockV1VersionRow({ files: 'not json' })).toStrictEqual({
    definition_hash: 'h1',
    definition_id: 'digest',
    form: '{"name":"Digest","brief":"Sum up the mail.","report":"wake"}',
    files: 'not json',
  });
});
