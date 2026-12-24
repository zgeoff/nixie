import { done, field, invalid, refuse } from '@heynixie/kernel';
import type { ActionOrigin, SubjectRef } from '@heynixie/kernel';
import { TAP_LIMITS, buildEventProblems } from '@heynixie/screen-page';
import { z } from 'zod';
import {
  CHANGE_IMPACT,
  INSTANCE_TYPE,
  SCREEN_KINDS,
  SCREEN_TYPE,
  WAKES,
  WIDGET_TYPE,
} from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { wokeTimes } from '../events/constants.ts';
import { refusals } from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import { readOwnScreen } from '../operations/read-own-screen.ts';
import { readScreenName } from '../operations/read-screen-name.ts';
import type { ScreenRow } from '../state/read-screen-row.ts';
import { readShownScreen } from '../state/read-shown-screen.ts';
import type { ScreensParts, ScreensWrite } from '../types.ts';
import { readRevision } from '../widgets/read-revision.ts';
import type { tappedMessage } from './tapped-message.ts';

const input = z.strictObject({
  shownID: z.string().max(64),
  region: z.string().max(32),
  name: z.string().min(1).max(TAP_LIMITS.nameChars),
  data: z.json().optional(),
  wantsWake: z.boolean(),
});

// Records one event of a page, and gives it to the thread that hears them and to whoever waits for it.
export function buildTap(kit: ScreensKit, parts: ScreensParts) {
  return kit.operation({
    description: 'Passes on what a page on the screen of this session sent.',
    input,
    content: ['name', 'data'],
    output: z.object({ hasWoken: z.boolean() }),
    refusal: z.discriminatedUnion('kind', [
      refusals.notShownNow,
      refusals.tooMany,
      refusals.notDeclared,
    ]),
    describeRefusal: describeScreensRefusal,
    check: (given) =>
      Buffer.byteLength(formatData(given.data) ?? '') > TAP_LIMITS.dataBytes
        ? invalid(['data'], 'the data is larger than 2 KiB')
        : undefined,
    impact: () => CHANGE_IMPACT,
    describe: (given) => ({
      sentence: 'Pass on what a page on this screen sent',
      fields: [{ label: 'Event', value: given.name }],
    }),
    apply: async (tx, given) => {
      const row = await readOwnScreen(tx, parts.options, tx.action);

      const shown = row === null ? null : await readShownScreen(tx, row, tx.nowMs);

      const region = shown?.layout?.regions.find(
        (one) => one.region === given.region && one.page?.shownID === given.shownID,
      );

      const page = region?.page ?? null;

      const revision =
        page === null
          ? null
          : await readRevision(tx, parts.versions, page.instance.widgetID, page.instance.revision);

      if (row === null || region === undefined || page === null || revision === null) {
        return refuse({ kind: 'not-shown-now' });
      }

      const problems = buildEventProblems(revision.body.manifest.events, given.name, given.data);

      if (problems.length > 0) {
        return refuse({ kind: 'not-declared', problems: [...problems] });
      }

      if (!parts.taps.take(`${row.screen_id}/${region.regionID}`, tx.nowMs)) {
        return refuse({ kind: 'too-many' });
      }

      const hasWoken = given.wantsWake && hasWakeLeft(row, tx.nowMs);
      const data = formatData(given.data);
      const instance = { type: INSTANCE_TYPE, id: page.instance.instanceID } as const;

      // A forget follows what names the subject itself, so the tap names the widget beside the instance.
      const copies = [instance, { type: WIDGET_TYPE, id: page.instance.widgetID }];

      const event = await tx.append({
        kind: SCREEN_KINDS.tapped,
        subject: { type: SCREEN_TYPE, id: row.screen_id },
        references: copies.map((target) => ({ role: 'copies', target })),
        clear: {
          regionID: region.regionID,
          shownID: given.shownID,
          instanceID: instance.id,
          revision: page.instance.revision,
          hasWoken,
        },
        payload: { region: region.region, name: given.name, data },
      });

      const value = {
        screenID: field.id(SCREEN_TYPE).parse(row.screen_id),
        screen: await readScreenName(tx, parts.options, row.session_id),
        region: region.region,
        instanceID: field.id(INSTANCE_TYPE).parse(instance.id),
        instance: page.instance.name,
        revision: page.instance.revision,
        name: given.name,
        data,
      };

      await writeTap(tx, parts, {
        eventID: event.eventID,
        isWall: row.is_wall === 1,
        hasWoken,
        action: tx.action,
        copies,
        value,
      });

      return done({ hasWoken });
    },
  });
}

function formatData(data: z.infer<typeof input>['data']): string | null {
  return data === undefined ? null : JSON.stringify(data);
}

// Counted from the stored taps, so a restart gives a page no more.
function hasWakeLeft(row: Pick<ScreenRow, 'woke_at_ms'>, nowMs: number): boolean {
  const woke = wokeTimes.parse(JSON.parse(row.woke_at_ms));

  return woke.filter((atMs) => nowMs - atMs < WAKES.withinMs).length < WAKES.count;
}

type Origin = Pick<ActionOrigin, 'actor' | 'cause'> & { readonly id: string };

type TappedValue = z.infer<typeof tappedMessage.value>;

interface Tap {
  readonly eventID: string;
  readonly isWall: boolean;
  readonly hasWoken: boolean;
  readonly action: Origin;
  readonly copies: readonly SubjectRef[];
  readonly value: TappedValue;
}

async function writeTap(tx: ScreensWrite, parts: ScreensParts, tap: Tap): Promise<void> {
  const message = { key: tap.eventID, value: tap.value, copies: tap.copies };

  // On a browser of yours the session is yours, so the message says only that a page sent it. It never
  // reads as something that you wrote.
  await parts.deliver(tx.wired, parts.options.threadID, 'tapped', {
    ...message,
    wake: tap.hasWoken,
    ...(tap.isWall ? { from: { action: tap.action } } : {}),
  });

  await parts.fire(tx.wired, 'tapped', {
    atMs: tx.nowMs,
    isMatch: (match) =>
      (match.screenID === undefined || match.screenID === tap.value.screenID) &&
      (match.instanceID === undefined || match.instanceID === tap.value.instanceID) &&
      (match.name === undefined || match.name === tap.value.name),
    message,
  });
}
