import { done, field, refuse } from '@heynixie/kernel';
import type { Actor, ReadTx } from '@heynixie/kernel';
import type { HeldQuery } from '@heynixie/versions';
import { z } from 'zod';
import { CHANGES_MOMENT, LINKED_KIND, MOMENT_TYPE, UNLINKED_KIND } from '../constants.ts';
import { momentIDField } from '../inputs/constants.ts';
import { readAsked } from '../reads/read-asker.ts';
import { readChangeableMoment } from '../reads/read-changeable-moment.ts';
import type { MomentLookup } from '../reads/read-changeable-moment.ts';
import type { MomentParts, MomentScope } from '../types.ts';
import { describeMomentRefusal, momentRefusal } from './moment-refusal.ts';
import { readShownTitle } from './read-shown-title.ts';

const CHANGES = {
  link: {
    description:
      'Links an item of your memory to the moment that explains it, as a "because" from the fact to the conversation. Use it when a fact was set in a moment you kept. To take a link away, use moments_unlink.',
    kind: LINKED_KIND,
    refusal: 'already-linked',
    sentence: 'Link an item of memory to',
    itemText: 'The item, by its ID. It may be a retired one.',
  },
  unlink: {
    description:
      'Takes the link between an item of your memory and a moment away, and keeps both. Use it when the moment no longer explains the item.',
    kind: UNLINKED_KIND,
    refusal: 'not-linked',
    sentence: 'Take the link to an item of memory from',
    itemText: 'The linked item, by its ID in items of moments_read.',
  },
} as const;

export function buildLink(parts: MomentParts, change: keyof typeof CHANGES) {
  const facts = CHANGES[change];

  const input = z.strictObject({
    momentID: momentIDField,
    itemID: field.subject(parts.options.linksTo).describe(facts.itemText),
  });

  type Named = z.infer<typeof input> & {
    readonly actor: Pick<Actor, 'id'>;
    readonly asker: HeldQuery;
  };

  const readLinkable = async (tx: ReadTx<MomentScope>, named: Named): Promise<MomentLookup> => {
    const found = await readChangeableMoment(tx, parts, {
      momentID: named.momentID,
      asker: named.asker,
    });

    if (found.kind === 'refused') {
      return found;
    }

    if (change === 'link') {
      const isPresent = (await tx.readSubjectState(named.itemID)) === 'present';

      const isHidden = isPresent
        ? await parts.options.linked?.readIsHidden(tx.wired, named.actor, named.itemID)
        : true;

      if (isHidden === true) {
        return refuse({ kind: 'no-such-item' });
      }
    }

    // an unlink of an item out of reach answers as for one that was never linked
    const isOutOfReach =
      change === 'unlink' &&
      (await parts.options.linked?.readIsHidden(tx.wired, named.actor, named.itemID)) === true;

    const linked = isOutOfReach
      ? undefined
      : await tx.db
          .selectFrom('moments_links')
          .select('event_id')
          .where('moment_id', '=', named.momentID)
          .where('item_type', '=', named.itemID.type)
          .where('item_id', '=', named.itemID.id)
          .executeTakeFirst();

    return (linked === undefined) === (change === 'link') ? found : refuse({ kind: facts.refusal });
  };

  return parts.kit.operation({
    description: facts.description,
    input,
    output: z.strictObject({}),
    refusal: momentRefusal,
    describeRefusal: describeMomentRefusal,
    check: async (named, tx) => {
      const asked = await readAsked(tx, parts.options, {
        actor: tx.action.actor,
        input: { ...named, actor: tx.action.actor },
      });

      const found = await readLinkable(tx, asked);

      return found.kind === 'refused' ? found : undefined;
    },
    impact: (named) => ({
      ...CHANGES_MOMENT,
      uses: [{ type: MOMENT_TYPE, id: named.momentID }, named.itemID],
    }),
    describe: async (named, tx) => {
      const shown = await readShownTitle(tx, parts, named.momentID);

      return { sentence: `${facts.sentence} ${shown.name}`, fields: [], basis: shown.basis };
    },
    sources: () => [],
    apply: async (tx, named) => {
      const asked = await readAsked(tx, parts.options, {
        actor: tx.action.actor,
        input: { ...named, actor: tx.action.actor },
      });

      const found = await readLinkable(tx, asked);

      if (found.kind === 'refused') {
        return found;
      }

      await tx.append({
        kind: facts.kind,
        subject: { type: MOMENT_TYPE, id: named.momentID },
        clear: { itemType: named.itemID.type, itemID: named.itemID.id },
      });

      await tx.withdrawQuestions({ type: MOMENT_TYPE, id: named.momentID });

      return done({});
    },
  });
}
