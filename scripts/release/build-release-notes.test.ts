import { expect, test } from 'bun:test';
import { buildReleaseNotes } from './build-release-notes.ts';

test('it lists the images, the migrations, and the settings that came and went', () => {
  const notes = buildReleaseNotes(['r/nixie:1.2.3@sha256:aa11'], {
    since: 'v1.2.2',
    migrations: [{ owner: 'garden', name: 'add-notes' }],
    addedSettings: ['origin'],
    removedSettings: ['hue'],
  });

  expect(notes).toBe(`
## Images

- \`r/nixie:1.2.3@sha256:aa11\`

## Migrations that the first start runs

- \`garden: add-notes\`

## New settings

- \`origin\`

## Settings that are gone, which nixie now skips with a warning

- \`hue\`
`);
});

test('it leaves out each section that would be empty', () => {
  const notes = buildReleaseNotes(['r/nixie:1.2.3@sha256:aa11'], {
    since: 'v1.2.2',
    migrations: [],
    addedSettings: [],
    removedSettings: [],
  });

  expect(notes).toBe('\n## Images\n\n- `r/nixie:1.2.3@sha256:aa11`\n');
});
