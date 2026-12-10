import type { PlaceKey, PlaceLevel } from '../place/types';

// A deployment as it stood before the upgrade: a directory whose entries each hold a level.
export interface FixturePlace {
  readonly id: string;
  readonly key: PlaceKey;
  readonly level: PlaceLevel;
}

export const fixturePlaces: readonly FixturePlace[] = [
  {
    id: 'p-blocked',
    key: { kind: 'site', domain: 'bad.example', subdomains: true },
    level: 'blocked',
  },
  { id: 'p-act', key: { kind: 'site', domain: 'example.org', subdomains: true }, level: 'act' },
  {
    id: 'p-read-inside',
    key: { kind: 'site', domain: 'private.example.org', subdomains: false },
    level: 'read',
  },
  {
    id: 'p-known-inside',
    key: { kind: 'site', domain: 'lobby.example.org', subdomains: false },
    level: 'known',
  },
  {
    id: 'p-read',
    key: { kind: 'site', domain: 'docs.example.net', subdomains: false },
    level: 'read',
  },
  {
    id: 'p-mail-act',
    key: { kind: 'mail_domain', domain: 'acme.example', subdomains: false },
    level: 'act',
  },
  { id: 'p-addr-known', key: { kind: 'address', address: 'sam@example.com' }, level: 'known' },
  { id: 'p-addr-read', key: { kind: 'address', address: 'ro@example.com' }, level: 'read' },
  { id: 'p-addr-act', key: { kind: 'address', address: 'pal@example.com' }, level: 'act' },
  { id: 'p-self', key: { kind: 'address', address: 'me@example.com' }, level: 'self' },
];
