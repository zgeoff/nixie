import { expect, test } from 'bun:test';
import { YAML } from 'bun';
import { buildConfigText } from './build-config-text.ts';

test('it writes each setting, and the path of each secret file, as nixie reads them', () => {
  const text = buildConfigText(
    {
      origin: 'https://nixie.example.com',
      owner_name: '1234: # not a comment',
      model_context_window: 32_000,
      egress_deny: ['203.0.113.0/24', '198.51.100.7'],
      home_models: [{ id: 'attic', model: 'moss-7b', sees_pictures: false }],
    },
    ['impd_token_path'],
  );

  expect(YAML.parse(text)).toStrictEqual({
    origin: 'https://nixie.example.com',
    owner_name: '1234: # not a comment',
    model_context_window: 32_000,
    egress_deny: ['203.0.113.0/24', '198.51.100.7'],
    home_models: [{ id: 'attic', model: 'moss-7b', sees_pictures: false }],
    impd_token_path: '/run/secrets/impd-token',
  });
});
