import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { collectMarkedValues } from '../authoring/collect-marked-values.ts';
import { done } from '../authoring/done.ts';
import { field } from '../authoring/field.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { buildListing } from './build-listing.ts';

test('it gives every listing of an operation the same schemas, worked out once', async () => {
  const testHost = await startTestHost({ features: [] });

  const find = () => testHost.capability().findListing('kernel.pause');
  const first = find();
  const second = find();

  invariant(first !== null && second !== null, 'the host lists kernel.pause');

  expect([second.input === first.input, second.output === first.output]).toStrictEqual([
    true,
    true,
  ]);
});

test('it refuses a change to a schema that every listing shares', async () => {
  const testHost = await startTestHost({ features: [] });

  const listing = testHost.capability().findListing('kernel.pause');

  invariant(listing !== null, 'the host lists kernel.pause');

  expect(() => Object.assign(listing.input, { description: 'A local label.' })).toThrow(TypeError);
});

test('it finds a file by what a refine refuses, and shows nothing of the refine in the listing', () => {
  const kit = defineFeature<object>()({ name: 'garden', subjects: {}, migrations: [] });
  const link = z.string().refine((text) => text.startsWith('https://'));
  const cover = z.union([link, field.file()]);

  const operation = kit.operation({
    description: 'Hangs a picture on the fence.',
    input: z.object({ cover }),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Hang a picture', fields: [] }),
    apply: () => done(null),
  });

  const listing = buildListing({
    name: 'garden.hang',
    feature: 'garden',
    about: null,
    effects: [],
    operation,
    outside: null,
    kernelImpact: null,
    storesResult: true,
    broughtBy: null,
  });

  const found = collectMarkedValues(listing.input, { cover: 'file-1' });

  expect({ paths: found.map((entry) => entry.path), shown: listing.input }).toStrictEqual({
    paths: [['cover']],
    shown: z.toJSONSchema(operation.input, { io: 'input' }),
  });
});
