import { expect, test } from 'bun:test';
import { collectRuleIssues } from './collect-rule-issues.ts';

test.each([
  ['its cause', { cause: ['garden.round', 'garden.pln'] }],
  ['the cause of an except block', { except: [{ cause: ['garden.pln'] }] }],
  ['an exact subject', { subjects: [{ type: 'garden.pln', id: 'job-1' }] }],
  [
    'an exact subject of an except block',
    { except: [{ subjects: [{ type: 'garden.pln', id: 'job-1' }] }] },
  ],
  ['more than one place', { cause: ['garden.pln'], except: [{ cause: ['garden.pln'] }] }],
])('it flags once a cause type that nothing has in %s', (_place, fields) => {
  const issues = collectRuleIssues(
    { name: 'no night jobs', ruling: 'deny', ...fields },
    {
      effects: new Set(),
      placeLists: new Set(),
      causeTypes: new Set(['garden.round']),
      actorIDs: new Set(),
    },
  );

  expect(issues).toStrictEqual([
    'it names the cause garden.pln, which nothing installed has, so that name matches no action until something that has it is installed',
  ]);
});

test.each([
  ['a type of the kernel', 'kernel.action'],
  ['a type that a feature has', 'garden.round'],
])('it never flags %s in a cause', (_type, cause) => {
  const issues = collectRuleIssues(
    { name: 'no night jobs', ruling: 'deny', cause: [cause] },
    {
      effects: new Set(),
      placeLists: new Set(),
      causeTypes: new Set(['kernel.action', 'garden.round']),
      actorIDs: new Set(),
    },
  );

  expect(issues).toStrictEqual([]);
});

test('it flags a worker that no installed feature has', () => {
  const issues = collectRuleIssues(
    { name: 'no runs', ruling: 'deny', actors: ['system/mail', 'system/maill'] },
    {
      effects: new Set(),
      placeLists: new Set(),
      causeTypes: new Set(),
      actorIDs: new Set(['system/mail']),
    },
  );

  expect(issues).toStrictEqual([
    'it names the unknown ID system/maill, which no agent or other caller has, so it matches no action',
  ]);
});

test('it flags a host with a scheme, a port or a path, and never one that is an address', () => {
  const issues = collectRuleIssues(
    {
      name: 'no trackers',
      ruling: 'deny',
      impact: {
        destinations: [
          { kind: 'host', in: ['tracker.example:8443', '[2001:db8::7]', 'shop.example'] },
        ],
      },
    },
    { effects: new Set(), placeLists: new Set(), causeTypes: new Set(), actorIDs: new Set() },
  );

  expect(issues).toStrictEqual([
    'it names the host tracker.example:8443, and a host has no scheme, port or path, so that name matches no place',
  ]);
});

test('it flags an origin with a path or no scheme, and never a pattern, a list or a usual port', () => {
  const issues = collectRuleIssues(
    {
      name: 'the lamp at home',
      ruling: 'allow',
      impact: {
        destinations: [
          {
            kind: 'origin',
            in: [
              'https://shop.example/pay',
              'shop.example:8443',
              'https://Shop.example:443',
              'https://*.shop.example:8443',
              '@known',
            ],
          },
        ],
      },
    },
    {
      effects: new Set(),
      placeLists: new Set(['@known']),
      causeTypes: new Set(),
      actorIDs: new Set(),
    },
  );

  expect(issues).toStrictEqual([
    'it names the origin https://shop.example/pay, and an origin is a scheme, a host and a port, such as http://192.168.1.20:11434, so that name matches no site that nixie can contact',
    'it names the origin shop.example:8443, and an origin is a scheme, a host and a port, such as http://192.168.1.20:11434, so that name matches no site that nixie can contact',
  ]);
});

test('it flags each name that no host can have, and never a pattern or another way to write a host', () => {
  const issues = collectRuleIssues(
    {
      name: 'no trackers',
      ruling: 'deny',
      impact: {
        destinations: [
          {
            kind: 'host',
            in: [
              'shop .example',
              'good.example@shop.example',
              '%73hop.example',
              '*.shop.example',
              '192.*.1.5',
              '192.168.001.*',
              '0x7f.*',
              '0x7f.*.',
              '0x7*.*',
              '*.007.example',
              'Bücher.example',
              '2130706433',
            ],
          },
        ],
      },
    },
    { effects: new Set(), placeLists: new Set(), causeTypes: new Set(), actorIDs: new Set() },
  );

  expect(issues).toStrictEqual([
    'it names the host shop .example, and a host has no scheme, port or path, so that name matches no place',
    'it names the host good.example@shop.example, and a host has no scheme, port or path, so that name matches no place',
    'it names the host %73hop.example, and a host has no scheme, port or path, so that name matches no place',
    'it names the host 192.168.001.*, and an IP address with a * takes each part as a plain number, such as 192.168.1.*, so that name matches no place',
    'it names the host 0x7f.*, and an IP address with a * takes each part as a plain number, such as 192.168.1.*, so that name matches no place',
    'it names the host 0x7f.*., and an IP address with a * takes each part as a plain number, such as 192.168.1.*, so that name matches no place',
    'it names the host 0x7*.*, and an IP address with a * takes each part as a plain number, such as 192.168.1.*, so that name matches no place',
  ]);
});

test('it flags a payment frame that is no origin, and never one in capitals or a usual pattern', () => {
  const issues = collectRuleIssues(
    {
      name: 'no card at the skimmer',
      ruling: 'deny',
      impact: {
        destinations: [
          {
            kind: 'payment-frame',
            in: [
              'https://skim.example/',
              'skim.example',
              'https://SKIM.example',
              'https://*.skim.example',
              'HTTPS://*.Skim.example:*',
              'https://pay.example@*.skim.example',
              'https://*ücher.example',
              'wss://*.skim.example',
              'https://skim.*:*',
              'https://*.skim.example:0443',
              'https://[0:0:0:0:0:0:0:1]:*',
              'https://*.skim.example:0*',
              'https://*.skim.example:',
              'https://*.skim.＊.example',
              'https://skim%2e*',
              'http://skim.example',
              'https://*.skim.example:99999*',
              'https://*.skim.example:7*0000',
              'https://*.skim.example:*08080',
              'https://0x7f.*',
              'https://0x*.*:443',
              'https://192.168.001.*:*',
              'https://10.*.1:8080',
              'https://*.1.20',
              'https://[*]',
              'https://[2001:db8:*]:8443',
            ],
          },
        ],
      },
    },
    { effects: new Set(), placeLists: new Set(), causeTypes: new Set(), actorIDs: new Set() },
  );

  expect(issues).toStrictEqual([
    'it names the payment frame https://skim.example/, and a payment frame is https and a host, such as https://pay.example, so that name matches no frame',
    'it names the payment frame skim.example, and a payment frame is https and a host, such as https://pay.example, so that name matches no frame',
    'it names the payment frame https://pay.example@*.skim.example, and a payment frame is https and a host, such as https://pay.example, so that name matches no frame',
    'it names the payment frame https://*ücher.example, and a * can’t share a part of a name with a letter outside ASCII, so that name matches no frame',
    'it names the payment frame https://*.skim.example:0*, and a payment frame is https and a host, such as https://pay.example, so that name matches no frame',
    'it names the payment frame https://*.skim.example:, and a payment frame is https and a host, such as https://pay.example, so that name matches no frame',
    'it names the payment frame https://*.skim.＊.example, and a payment frame is https and a host, such as https://pay.example, so that name matches no frame',
    'it names the payment frame https://skim%2e*, and a payment frame is https and a host, such as https://pay.example, so that name matches no frame',
    'it names the payment frame https://*.skim.example:99999*, and a payment frame is https and a host, such as https://pay.example, so that name matches no frame',
    'it names the payment frame https://*.skim.example:7*0000, and a payment frame is https and a host, such as https://pay.example, so that name matches no frame',
    'it names the payment frame https://*.skim.example:*08080, and a payment frame is https and a host, such as https://pay.example, so that name matches no frame',
    'it names the payment frame https://0x7f.*, and an IP address with a * takes each part as a plain number, such as 192.168.1.*, so that name matches no frame',
    'it names the payment frame https://0x*.*:443, and an IP address with a * takes each part as a plain number, such as 192.168.1.*, so that name matches no frame',
    'it names the payment frame https://192.168.001.*:*, and an IP address with a * takes each part as a plain number, such as 192.168.1.*, so that name matches no frame',
  ]);
});

test.each([
  "destinations.exists(place, place.startsWith('Sam'))",
  "destinations.exists(place, place.endsWith('Sam'))",
  "destinations.all(place, !place.contains('Sam'))",
  "destinations.exists(place, place == 'Sam')",
  "destinations[0] != 'Sam'",
  "'Sam' in destinations",
  "destinations[0] in ['kim', 'Sam']",
  "args.to == 'Kim' && destinations[0].startsWith('Sam')",
  "destinations[0].startsWith('Sam') == true",
  String.raw`destinations[0].startsWith('S\x61m') || destinations[1].startsWith('Sam')`,
])('it flags once a capital in a part of an address in %s', (condition) => {
  const issues = collectRuleIssues(
    { name: 'no mail to Sam', ruling: 'deny', condition, note: 'never to Sam' },
    { effects: new Set(), placeLists: new Set(), causeTypes: new Set(), actorIDs: new Set() },
  );

  expect(issues).toStrictEqual([
    'its condition compares a place with "Sam", and nixie holds each address in lower case, so that text matches no address. Write "sam" instead',
  ]);
});

test.each([
  ['a part in lower case', "destinations[0].startsWith('sam')"],
  [
    'a whole address, which takes the form that nixie holds',
    "destinations[0] == 'Sam@Shop.example'",
  ],
  ['a part with the @', "destinations[0].endsWith('@Shop.example')"],
  ['a site', "destinations[0] == 'https://shop.example/Beds'"],
  ['a text beside another argument', "args.to == 'Sam' && size(destinations) == 1"],
  ['the name of an argument', "args['sentTo'] in destinations"],
  ['a time zone', "now.getHours('Australia/Sydney') == size(destinations)"],
])('it never flags the capitals of %s', (_name, condition) => {
  const issues = collectRuleIssues(
    { name: 'no mail to Sam', ruling: 'deny', condition, note: 'never to Sam' },
    { effects: new Set(), placeLists: new Set(), causeTypes: new Set(), actorIDs: new Set() },
  );

  expect(issues).toStrictEqual([]);
});
