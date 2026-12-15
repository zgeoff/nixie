---
name: widgets
description:
  Shows how to read inputs, handle updates and send events when writing or editing a widget.
covered-tools:
  - widget.write
  - widget.edit
---

Use `window.nixie` inside a widget page. Draw once from saved inputs and subscribe to later changes.
You see a fresh page in preview, so you cannot tell whether a live page handled an update.

```js
function draw(inputs) {
  document.querySelector('output').textContent = inputs.title;
}

draw(nixie.inputs);

nixie.onInputsChanged(draw); // widget.set_inputs

nixie.onMessage((data) => flash(data.color)); // widget.send, once

button.onclick = () => nixie.send('refresh', { day: 'today' }, { wake: true });

nixie.data(url).then(show); // declared source
nixie.onData((url) => nixie.data(url).then(show));

const { width, height } = nixie.size();

img.src = nixie.image(imageID); // declared image
```
