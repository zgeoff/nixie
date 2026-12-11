import { expect, test } from 'bun:test';
import { useChatChannels } from '../test-utils/use-chat-channels';
import { parsePlaceRulePattern } from './parse-place-rule-pattern';
import { toPlaceRulePattern } from './to-place-rule-pattern';

test.each([
  { text: 'example.org', key: { kind: 'site', domain: 'example.org', subdomains: false } },
  { text: '*.example.org', key: { kind: 'site', domain: 'example.org', subdomains: true } },
  { text: '*@example.org', key: { kind: 'mail_domain', domain: 'example.org', subdomains: false } },
  {
    text: '*@*.example.org',
    key: { kind: 'mail_domain', domain: 'example.org', subdomains: true },
  },
  { text: 'sam@example.org', key: { kind: 'address', address: 'sam@example.org' } },
  { text: '+61455501234', key: { kind: 'phone', e164: '+61455501234' } },
  { text: 'signal:u1', key: { kind: 'handle', channel: 'signal', id: 'u1' } },
] as const)(
  '#parsePlaceRulePattern reads $text as the key that #toPlaceRulePattern writes it from',
  (row) => {
    useChatChannels(['signal']);

    expect([parsePlaceRulePattern(row.text), toPlaceRulePattern(row.key)]).toStrictEqual([
      row.key,
      row.text,
    ]);
  },
);

test.each(['@known', '@self', '@task', '*', 'a*b.example.org', '*.com', 'not a place'])(
  '#parsePlaceRulePattern reads %s as no place',
  (text) => {
    expect(parsePlaceRulePattern(text)).toBeNull();
  },
);
