import type { Effect } from '../types';

export interface FixtureCall {
  readonly title: string;
  readonly tool: string;
  readonly effects: readonly Effect[];
  readonly destinations: readonly string[];

  // the destination the call replies to, in the old decision point
  readonly replyTarget?: string;
  readonly task?: { readonly id: string; readonly destinations: readonly string[] };
}

export const fixtureCalls: readonly FixtureCall[] = [
  {
    title: 'fetch of a blocked site',
    tool: 'web.fetch',
    effects: ['fetch'],
    destinations: ['https://www.bad.example/x'],
  },
  {
    title: 'fetch of a blocked subdomain',
    tool: 'web.fetch',
    effects: ['fetch'],
    destinations: ['https://a.bad.example/x'],
  },
  {
    title: 'fetch of a site that no place covers',
    tool: 'web.fetch',
    effects: ['fetch'],
    destinations: ['https://other.test/a'],
  },
  {
    title: 'fetch of a site at act',
    tool: 'web.fetch',
    effects: ['fetch'],
    destinations: ['https://api.example.org/a'],
  },
  {
    title: 'fetch of a site at read',
    tool: 'web.fetch',
    effects: ['fetch'],
    destinations: ['https://docs.example.net/a'],
  },
  {
    title: 'fetch of a narrower read site inside act',
    tool: 'web.fetch',
    effects: ['fetch'],
    destinations: ['https://private.example.org/a'],
  },
  {
    title: 'post to a site at read',
    tool: 'web.post',
    effects: ['send'],
    destinations: ['https://docs.example.net/a'],
  },
  {
    title: 'post to a site at act',
    tool: 'web.post',
    effects: ['send'],
    destinations: ['https://api.example.org/a'],
  },
  {
    title: 'post to a narrower read site inside act',
    tool: 'web.post',
    effects: ['send'],
    destinations: ['https://private.example.org/a'],
  },
  {
    title: 'post to a narrower known site inside act',
    tool: 'web.post',
    effects: ['send'],
    destinations: ['https://lobby.example.org/a'],
  },
  {
    title: 'device call at a site at act',
    tool: 'home.lights',
    effects: ['device'],
    destinations: ['https://api.example.org/a'],
  },
  {
    title: 'device call at a narrower read site inside act',
    tool: 'home.lights',
    effects: ['device'],
    destinations: ['https://private.example.org/a'],
  },
  {
    title: 'device call at a site at read',
    tool: 'home.lights',
    effects: ['device'],
    destinations: ['https://docs.example.net/a'],
  },
  {
    title: 'device call with no destination',
    tool: 'home.lights',
    effects: ['device'],
    destinations: [],
  },
  { title: 'write with no destination', tool: 'mail.label', effects: ['write'], destinations: [] },
  { title: 'read with no destination', tool: 'mail.search', effects: ['read'], destinations: [] },
  {
    title: 'send to a known contact',
    tool: 'mail.send',
    effects: ['send'],
    destinations: ['sam@example.com'],
  },
  {
    title: 'send to a stranger',
    tool: 'mail.send',
    effects: ['send'],
    destinations: ['stranger@elsewhere.test'],
  },
  {
    title: 'send to an address at act',
    tool: 'mail.send',
    effects: ['send'],
    destinations: ['pal@example.com'],
  },
  {
    title: 'send to an address at read',
    tool: 'mail.send',
    effects: ['send'],
    destinations: ['ro@example.com'],
  },
  {
    title: 'send to yourself',
    tool: 'mail.send',
    effects: ['send'],
    destinations: ['me@example.com'],
  },
  {
    title: 'send to a mail domain at act',
    tool: 'mail.send',
    effects: ['send'],
    destinations: ['boss@acme.example'],
  },
  {
    title: 'send to a mail domain at act and a stranger',
    tool: 'mail.send',
    effects: ['send'],
    destinations: ['boss@acme.example', 'stranger@elsewhere.test'],
  },
  {
    title: 'reply to a stranger',
    tool: 'mail.reply',
    effects: ['send'],
    destinations: ['stranger@elsewhere.test'],
    replyTarget: 'stranger@elsewhere.test',
  },
  {
    title: 'reply to a known contact',
    tool: 'mail.reply',
    effects: ['send'],
    destinations: ['sam@example.com'],
    replyTarget: 'sam@example.com',
  },
  {
    title: 'reply to an address at read',
    tool: 'mail.reply',
    effects: ['send'],
    destinations: ['ro@example.com'],
    replyTarget: 'ro@example.com',
  },
  {
    title: 'send from a task that lists the stranger',
    tool: 'mail.send',
    effects: ['send'],
    destinations: ['stranger@elsewhere.test'],
    task: { id: 'digest', destinations: ['stranger@elsewhere.test'] },
  },
  {
    title: 'send from a task that lists another address',
    tool: 'mail.send',
    effects: ['send'],
    destinations: ['stranger@elsewhere.test'],
    task: { id: 'digest', destinations: ['other@elsewhere.test'] },
  },
  {
    title: 'delete at a site at act',
    tool: 'mail.purge',
    effects: ['delete'],
    destinations: ['https://api.example.org/a'],
  },
  {
    title: 'spend at a site at act',
    tool: 'shop.buy',
    effects: ['spend'],
    destinations: ['https://api.example.org/a'],
  },
  {
    title: 'install from a registry at act',
    tool: 'device.add_package',
    effects: ['install_package'],
    destinations: ['https://api.example.org/a'],
  },
  { title: 'note with no destination', tool: 'notes.write', effects: ['note'], destinations: [] },
  {
    title: 'read and send to a site and an address, both at act',
    tool: 'calendar.invite',
    effects: ['send'],
    destinations: ['https://api.example.org/a', 'pal@example.com'],
  },
  {
    title: 'device call to a site and an address, both at act',
    tool: 'home.lights',
    effects: ['device'],
    destinations: ['https://api.example.org/a', 'pal@example.com'],
  },
  {
    title: 'write to an address at read',
    tool: 'mail.label',
    effects: ['write'],
    destinations: ['ro@example.com'],
  },
  {
    title: 'write to a known contact',
    tool: 'mail.label',
    effects: ['write'],
    destinations: ['sam@example.com'],
  },
];
