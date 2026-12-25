// What the assistant reads before it first writes the page of a widget.
export const WIDGET_SKILL = {
  name: 'screens:widgets',
  files: {
    'SKILL.md': `---
name: widgets
description: Shows how the page of a widget reads its inputs, handles updates and sends events. Read it before you write or edit a widget.
covered-tools:
  - screens_write_widget
  - screens_edit_widget
---

Use \`window.nixie\` inside the page of a widget. Draw once from the saved inputs, and subscribe to
later changes. You see a fresh page in a preview, so you can't tell from it whether a live page
handled an update.

\`\`\`js
function draw(inputs) {
  document.querySelector('output').textContent = inputs.title;
}

draw(nixie.inputs);

nixie.onInputsChanged(draw); // screens_set_inputs

nixie.onMessage((data) => flash(data.color)); // screens_send_to_page, once

button.onclick = () => nixie.send('refresh', { day: 'today' }, { wake: true });

nixie.data(url).then((reply) => show(JSON.parse(reply.body))); // a declared source
nixie.onData((url) => nixie.data(url).then((reply) => show(JSON.parse(reply.body))));

const { width, height } = nixie.size();

img.src = nixie.image(fileID); // a declared picture
\`\`\`

The page reaches nothing else. Declare each address that it reads, each picture and each package in
the manifest.
`,
  },
} as const;
