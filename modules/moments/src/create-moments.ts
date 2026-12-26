import { defineFeature } from '@heynixie/kernel';
import type { ActionOrigin, SubjectRef } from '@heynixie/kernel';
import { search } from '@heynixie/search';
import { threads } from '@heynixie/threads';
import { TOOL_USE_SHORT_ID_PREFIX } from './constants.ts';
import { MOMENT_MESSAGE_TYPES } from './messages/moment-message-types.ts';
import { buildChangeState } from './operations/build-change-state.ts';
import { buildEdit } from './operations/build-edit.ts';
import { buildFindItems } from './operations/build-find-items.ts';
import { buildFind } from './operations/build-find.ts';
import { buildForget } from './operations/build-forget.ts';
import { buildKeep } from './operations/build-keep.ts';
import { buildLink } from './operations/build-link.ts';
import { buildListHolding } from './operations/build-list-holding.ts';
import { buildNote } from './operations/build-note.ts';
import { buildRead } from './operations/build-read.ts';
import { buildReflect } from './operations/build-reflect.ts';
import { buildRemoveReflection } from './operations/build-remove-reflection.ts';
import { readLinksTo } from './reads/read-links-to.ts';
import { readWeekCount } from './reads/read-week-count.ts';
import { renderWeekLine } from './reads/render-week-line.ts';
import { MOMENT_MIGRATIONS } from './schema/moment-migrations.ts';
import { MOMENT_TEXTS, createMomentTexts } from './search/moment-texts.ts';
import { buildMomentItems } from './state/build-moment-items.ts';
import { stretchesProjection } from './state/stretches-projection.ts';
import type { MomentOptions, MomentParts, MomentTables } from './types.ts';

// Stretches of any thread, kept under a title. The messages stay where they are, and each tool use
// is copied, because a result expires long before a message does.
export function createMoments(options: MomentOptions) {
  const items = buildMomentItems();
  const texts = createMomentTexts();

  const kit = defineFeature<MomentTables>()({
    name: 'moments',
    subjects: {
      moment: { shortIDPrefix: 'mom', forget: 'plain' },
      'tool-use': { shortIDPrefix: TOOL_USE_SHORT_ID_PREFIX, forget: 'plain' },
    },
    migrations: [...items.migrations, ...MOMENT_MIGRATIONS],
    uses: {
      search: search.use(MOMENT_TEXTS),
      messages: threads.messages.use(MOMENT_MESSAGE_TYPES),
    },
  });

  const parts: MomentParts = {
    kit,
    items,
    search: kit.uses.search,
    messages: kit.uses.messages,
    options,
  };

  return {
    feature: kit.feature({
      about: 'keep stretches of a conversation.',
      operations: {
        'moments.keep': buildKeep(parts),
        'moments.edit': buildEdit(parts),
        'moments.reflect': buildReflect(parts),
        'moments.link': buildLink(parts, 'link'),
        'moments.unlink': buildLink(parts, 'unlink'),
        'moments.retire': buildChangeState(parts, 'retire'),
        'moments.restore': buildChangeState(parts, 'restore'),
        'moments.find': buildFind(parts, texts.rank),
        'moments.read': buildRead(parts),
        'moments.note': buildNote(parts),
        'moments.remove-reflection': buildRemoveReflection(parts),
        'moments.list-holding': buildListHolding(parts),
        'moments.find-items': buildFindItems(parts),
        'moments.forget': buildForget(parts),
      },
      inMemory: [texts.projection],
      projections: [kit.projection(items.projection), kit.projection(stretchesProjection)],
    }),

    // How many moments the week has, in a line for the conversation's model.
    readWeekLine: kit.readPort(async (tx) => {
      const count = await readWeekCount(tx, options.conversationThreadID);

      return renderWeekLine(count);
    }),

    // The active moments linked to each item, for a feature that shows them.
    readLinksTo: kit.readPort((tx, action: ActionOrigin, linked: readonly SubjectRef[]) =>
      readLinksTo(tx, parts, action, linked),
    ),
  };
}
