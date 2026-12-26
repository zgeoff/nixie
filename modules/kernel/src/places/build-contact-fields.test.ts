import { expect, test } from 'bun:test';
import { buildContactFields } from './build-contact-fields.ts';

test('it names each contact that is not a destination, with its origin and range', () => {
  expect(
    buildContactFields({
      destinations: [
        { kind: 'host', id: 'Shop.example' },
        { kind: 'host', id: 'bücher.example' },
        { kind: 'address', id: 'robin@post.example' },
      ],
      contacts: [
        { origin: 'https://shop.example', within: null },
        { origin: 'https://xn--bcher-kva.example', within: null },
        { origin: 'https://shop.example:8443', within: null },
        { origin: 'http://shop.example', within: null },
        { origin: 'https://shop.example', within: '192.168.1.0/24' },
        { origin: 'https://api.post.example', within: null },
      ],
    }),
  ).toStrictEqual([
    { label: 'Contacts', value: 'https://shop.example:8443' },
    { label: 'Contacts', value: 'http://shop.example' },
    { label: 'Contacts', value: 'https://shop.example, at an address in 192.168.1.0/24' },
    { label: 'Contacts', value: 'https://api.post.example' },
  ]);
});

test('it names a contact on another port, also when the feature wrote the port in the destination', () => {
  expect(
    buildContactFields({
      destinations: [{ kind: 'host', id: 'shop.example:8443' }],
      contacts: [{ origin: 'https://shop.example:8443', within: null }],
    }),
  ).toStrictEqual([{ label: 'Contacts', value: 'https://shop.example:8443' }]);
});

test('it says that an action can contact any site', () => {
  expect(
    buildContactFields({ destinations: [{ kind: 'host', id: 'shop.example' }], contacts: 'any' }),
  ).toStrictEqual([{ label: 'Contacts', value: 'It can contact any site' }]);
});
