import { expect, test } from 'bun:test';
import { collectPlaceFileRules } from './collect-place-file-rules';

function setupTest() {
  return {
    library: { kind: 'site', domain: 'library.example.org', subdomains: true } as const,
    tickets: { kind: 'site', domain: 'tickets.example.com', subdomains: false } as const,
    evil: { kind: 'site', domain: 'evil.example', subdomains: false } as const,
  };
}

test('#collectPlaceFileRules turns each trust of places.yaml into the place rule of its level', () => {
  const ctx = setupTest();

  const rules = collectPlaceFileRules([
    { key: ctx.library, trust: 'read', name: null },
    { key: ctx.tickets, trust: 'act', name: null },
    { key: ctx.evil, trust: 'blocked', name: null },
  ]);

  expect([...rules].map(([id, rule]) => [id, rule.outcome, rule.destinations])).toStrictEqual([
    ['place-blocked', 'deny', ['evil.example']],
    ['place-read', 'allow', ['*.library.example.org', 'tickets.example.com']],
    ['place-act', 'allow', ['@owner', 'tickets.example.com']],
  ]);
});

test('#collectPlaceFileRules writes no rule for an entry at known', () => {
  const ctx = setupTest();
  const rules = collectPlaceFileRules([{ key: ctx.library, trust: 'known', name: null }]);

  expect(rules.size).toBe(0);
});
