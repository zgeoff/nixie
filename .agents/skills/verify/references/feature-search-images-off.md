# search-images-off

Contents: [Journey](#journey), [End state](#end-state).

A nixie whose config has no `search` section has no web search, and one with no `images` section has
no image tools. nixie then offers the model no `web.search` tool and no `image.` tool, answers each
`images` procedure with `FEATURE_OFF`, and leaves both features out of the features that
`nixie.read` reports. Search has no page in the web client. For images, the web client hides the
Images entry of its menu, and a direct visit to `/images` shows the text "This feature is off in
this nixie". The search-off and images-off e2e suites check `nixie.read`. They also check that nixie
refuses to start when its `search` section has no `credential`.

Run this journey on `local` only, on an `up` of its own, because [drawing](feature-drawing.md) and
[images-page](feature-images-page.md) need images on:

- On `local`, run `NIXIE_VERIFY_NO_IMAGES=1 NIXIE_VERIFY_NO_SEARCH=1 bun verify up --restart` and
  `bun verify doctor`. That starts a test build of nixie with no `images` or `search` section in its
  config. The variables apply to that one `up`, so both features stay off until the next
  `up --restart` without them.
- On `preview`, skip this journey and list the feature as not verified there in your reply. The
  preview's config holds an `images` section, so its images are on.

## Journey

1. Sign the browser in, and open the conversation page. It shows the Send button and, in the menu,
   no link named "Images".

   ```bash
   bun verify use --feature search-images-off
   bun verify sign-in
   bun verify browser goto /
   bun verify browser snapshot --until-text 'Send' --until-no-text 'link "Images"'
   ```

2. Visit the images page by its address. It shows that the feature is off.

   ```bash
   bun verify browser goto /images
   bun verify browser snapshot --until-text 'This feature is off in this nixie'
   ```

3. Check that nixie gave the model no image tool and no search tool:

   ```bash
   bun verify db query "with last as (select payload from records where kind = 'server.started' order by sequence desc limit 1) select (select count(*) from last, json_each(last.payload, '$.given.tools') t where t.value like 'image.%') as image_tools, (select count(*) from last, json_each(last.payload, '$.given.tools') t where t.value = 'web.search') as search_tools, (select count(*) from last, json_each(last.payload, '$.given.tools') t where t.value = 'task.start') as task_start_tools" --expect-data '{"rows":[{"image_tools":0,"search_tools":0,"task_start_tools":1}]}'
   ```

## End state

- In step 1, the menu held no Images entry.
- In step 2, the images page said that the feature is off in this nixie.
- In step 3, the model's tool list held no `image.` tool and no `web.search` tool.

Whether the journey passed or failed, run `bun verify up --restart` without either variable, then
`bun verify doctor`, so the next journey has images and search on. To re-run this journey after a
fix, start with `NIXIE_VERIFY_NO_IMAGES=1 NIXIE_VERIFY_NO_SEARCH=1 bun verify up --restart` again,
because a restart without them turns both features on.
