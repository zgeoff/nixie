import { expect, test } from 'bun:test';
import { startPlacesHost } from '../test-utils/start-places-host.ts';

test('it asks for one contact, and marks it known with its name on a yes', async () => {
  const ctx = await startPlacesHost();

  const asked = await ctx.assistant.act('places.propose-contact', {
    place: 'Sam@Example.org',
    name: 'Sam (plumber)',
  });

  const card = await ctx.readCard();

  await ctx.you.act('kernel.answer', {
    questionID: card.questionID,
    seenDescriptionVersion: card.version,
    choice: 'approve',
  });

  const listed = await ctx.readList({ level: 'known', detail: true });

  expect({ asked: asked.kind, drawn: card.drawn, places: listed.places }).toMatchObject({
    asked: 'asked',
    drawn: {
      sentence: 'Mark a contact known',
      fields: [
        { label: 'Place', value: 'sam@example.org' },
        { label: 'Name', value: 'Sam (plumber)' },
      ],
    },
    places: [{ place: 'sam@example.org', name: 'Sam (plumber)', addedBy: 'proposal' }],
  });
});

test('it keeps the entry and the name of a contact that is known already', async () => {
  const ctx = await startPlacesHost();
  const placeID = await ctx.mark('sam@example.org', 'Sam');

  await ctx.assistant.act('places.propose-contact', { place: 'sam@example.org', name: 'Another' });

  const card = await ctx.readCard();

  await ctx.you.act('kernel.answer', {
    questionID: card.questionID,
    seenDescriptionVersion: card.version,
    choice: 'approve',
  });

  const listed = await ctx.readList({ level: 'known' });

  expect(listed.places).toMatchObject([{ placeID, name: 'Sam' }]);
});

test.each<[string, string, object]>([
  ['text it cannot read', 'not a place', { kind: 'unreadable', place: 'not a place' }],
  ['a whole mail domain', '@example.org', { kind: 'unreadable', place: '@example.org' }],
  ['a site with its subdomains', '*.example.org', { kind: 'unreadable', place: '*.example.org' }],
  ['your own address', 'ROBIN@home.example', { kind: 'yours', place: 'robin@home.example' }],
  ['a blocked place', 'ads.example', { kind: 'blocked' }],
])('it refuses %s before a card', async (_title, place, refusal) => {
  const ctx = await startPlacesHost();

  await ctx.block('ads.example');

  const proposed = await ctx.assistant.act('places.propose-contact', { place });
  const questions = await ctx.you.act('kernel.questions', { state: 'open' });

  expect({ proposed, questions }).toMatchObject({
    proposed: { kind: 'refused', refusal },
    questions: { kind: 'done', value: [] },
  });
});

test.each([
  ['a whole mail domain', '@orchard.example'],
  ['a site with its subdomains', '*.orchard.example'],
  ['text it cannot read', 'Robin at the orchard'],
])('it says that a contact is one place when it refuses %s', async (_title, place) => {
  const ctx = await startPlacesHost();
  const proposed = await ctx.assistant.act('places.propose-contact', { place });

  expect(proposed).toMatchObject({
    kind: 'refused',
    sentence: `"${place}" doesn't name one address, phone number or site, so it can't be a contact. Write an address alone, with no name around it, and a number with its country, such as +44 7700 900123. For a whole mail domain, or a site with its subdomains, use places_propose.`,
  });
});
