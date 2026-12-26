import { seedDamagedPayload } from '@heynixie/events/test-utils';
import type { Policy } from '@heynixie/kernel';
import { forgetAndReadTraces, startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { createPlaces } from '../create-places.ts';
import { buildProposal } from './build-proposal.ts';

// A host with the places feature alone, one place of your own, and a policy that asks before the
// assistant widens access, with helpers that throw unless the call ends as the happy path.
export async function startPlacesHost() {
  // Whether the assistant acts in a browser now.
  const browser = { isActing: false };

  const secrets = new Set<string>();

  const places = createPlaces({
    isYou: (actor) => actor.id === 'you',
    scrubText: (text) =>
      [...secrets].reduce((left, secret) => left.replaceAll(secret, '[secret removed]'), text),
    own: [() => Promise.resolve([{ place: 'Robin@home.example', sinceSeq: 7 }])],
    readIsActing: () => Promise.resolve(browser.isActing),
    hostKinds: ['host', 'repository-host'],
  });

  const judged: { readonly operation: string; readonly widensAccess: boolean }[] = [];

  const policy: Policy = (_wired, input) => {
    judged.push({ operation: input.operation, widensAccess: input.impact.widensAccess });

    return Promise.resolve({
      kind: input.impact.widensAccess && input.actor.id === 'assistant' ? 'ask' : 'allow',
      reason: { text: 'the test policy', credits: [], detail: { effects: [...input.effects] } },
    });
  };

  const running = await startTestHost({
    features: [places.feature],
    actors: [
      { id: 'you', label: 'You' },
      { id: 'assistant', label: 'The assistant' },
      { id: 'host', label: 'The host' },
    ],
    policy,
    startMs: Date.parse('2026-12-16T09:00:00.000Z'),
  });

  const you = running.capability();

  const assistant = running.host.capability({ id: 'assistant', label: 'The assistant' }, [
    'places.list',
    'places.block',
    'places.remove',
    'places.propose',
    'places.propose-contact',
  ]);

  const readList = async (input = {}) => {
    const listed = await you.act('places.list', input);

    invariant(listed.kind === 'done', 'the list reads');

    return listed.value;
  };

  return {
    running,
    browser,
    you,
    assistant,
    host: running.host.capability({ id: 'host', label: 'The host' }, [
      'places.list',
      'places.mark',
      'places.remove',
    ]),
    readList,
    writeSecret: (secret: string) => {
      secrets.add(secret);
    },

    // Each entry of the list in short, your own ones left out.
    readEntries: async (input = {}) => {
      const listed = await readList(input);

      return listed.places
        .filter((place) => place.level !== 'yours')
        .map((place) => `${place.level} ${place.place ?? 'unreadable'}`);
    },
    mark: async (place: string, name?: string) => {
      const input = name === undefined ? { place } : { place, name };

      const marked = await you.act('places.mark', input);

      invariant(marked.kind === 'done', `${place} was marked`);

      return marked.value.placeID;
    },
    block: async (place: string) => {
      const blocked = await you.act('places.block', { place });

      invariant(blocked.kind === 'done', `${place} was blocked`);

      return blocked.value.placeID;
    },
    readKept: (list: 'isKnown' | 'isBlocked' | 'isOwn', kind: string, id: string) =>
      running.host.readPorts((wired) => places[list](wired, { kind, id })),
    readOffers: (destinations: readonly { readonly kind: string; readonly id: string }[]) =>
      running.host.readPorts((wired) =>
        places.readOffers(wired, {
          check: { kind: 'new' },
          actor: { id: 'assistant', label: 'The assistant' },
          operation: 'post.send',
          input: {},
          inputDigest: 'digest',
          contentArgs: null,
          impact: {
            changesData: true,
            undoable: false,
            destinations,
            contacts: [],
            widensAccess: false,
          },
          effects: ['post.send'],
          cause: [],
          presence: null,
          atMs: 0,
        }),
      ),
    propose: () => assistant.act('places.propose', buildProposal()),
    readCard: async () => {
      const questions = await you.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', 'the questions read');

      const [card] = questions.value;

      invariant(
        card?.description.kind === 'drawn' && card.reason.kind === 'ruling',
        'a drawn card waits',
      );

      return {
        questionID: card.id,
        version: card.description.version,
        drawn: card.description.value,
        detail: card.reason.reason.detail,
      };
    },
    readForgetWidens: () =>
      judged.findLast((one) => one.operation === 'kernel.forget')?.widensAccess,
    damage: async (placeID: string) => {
      const events = await running.readOpenedLog();

      const event = events.find((one) => one.envelope.subject.id === placeID);

      invariant(event !== undefined, 'the place has an event');

      await seedDamagedPayload(running.store, event.envelope.eventID);
    },
    readTraces: (words: string, forget: () => Promise<unknown>) =>
      forgetAndReadTraces(running, { words, forget }),
    readStoreText: () => Buffer.from(running.store.readBytes()).toString('latin1'),
  };
}
