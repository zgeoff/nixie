import { expect, test } from 'bun:test';
import { startScreensHost } from '../test-utils/start-screens-host.ts';

function setupTest() {
  return startScreensHost();
}

test('it keeps the revision when you rewrite the same files and picture', async () => {
  const ctx = await setupTest();
  const fileID = await ctx.paint();

  const name = 'Pond watch';
  const manifest = { images: [fileID] };

  const widgetID = await ctx.addDraft({ name, manifest, html: '<p>Water levels</p>' });

  const page = { path: 'index.html', text: `<img src="pictures/${fileID}" alt="Pond">` };

  await ctx.conversation.run('screens.edit-widget', {
    widgetID,
    revision: 1,
    changes: [{ put: page }],
  });

  const rewritten = await ctx.conversation.run('screens.write-widget', {
    widgetID,
    revision: 2,
    name,
    manifest,
    put: [page],
  });

  await ctx.forgetFile(fileID);

  const published = await ctx.conversation.run('screens.publish-widget', { widgetID, revision: 2 });
  const history = await ctx.conversation.run('screens.read-widget', { widgetID, history: true });

  expect({ rewritten, published, history }).toStrictEqual({
    rewritten: { widgetID, revision: 2 },
    published: { instanceIDs: [], screenIDs: [] },
    history: {
      kind: 'history',
      revisions: [
        { revision: 1, atMs: expect.any(Number), isPublished: false },
        { revision: 2, atMs: expect.any(Number), isPublished: true },
      ],
    },
  });
});
