import { expect, mock, test } from 'bun:test';
import { fireEvent, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { MicrophoneContext } from '../../../system/microphone/microphone-context.ts';
import { buildStubMicrophone } from '../../../system/test-utils/build-stub-microphone.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../../system/test-utils/render.tsx';
import type { StatefulComposerProps } from './test-utils/stateful-composer.tsx';
import { StatefulComposer } from './test-utils/stateful-composer.tsx';
import type { ComposedMessage } from './types.ts';

function setupTest(props: Partial<StatefulComposerProps> = {}) {
  const onSend = mock<(message: ComposedMessage) => void>();

  const rendered = render(
    <StatefulComposer onSend={onSend} readPicture={(file) => Promise.resolve(file)} {...props} />,
    { nixie: buildStubNixie({}).nixie },
  );

  return {
    onSend,
    rendered,
    user: userEvent.setup(),
    box: rendered.getByRole('textbox', { name: 'Message' }),
  };
}

test('it sends which part of the text you pasted', async () => {
  const ctx = setupTest();

  await ctx.user.type(ctx.box, 'see ');
  await ctx.user.paste('this link');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Send' }));

  expect(ctx.onSend).toHaveBeenCalledExactlyOnceWith({
    text: 'see this link',
    pasted: [{ start: 4, end: 13, source: 'pasted' }],
    files: [],
  });
});

test('it sends only the span and the text that a delete leaves of a paste', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.box);
  await ctx.user.paste('hello');
  await ctx.user.keyboard('{Backspace}{Enter}');

  expect(ctx.onSend).toHaveBeenCalledExactlyOnceWith({
    text: 'hell',
    pasted: [{ start: 0, end: 4, source: 'pasted' }],
    files: [],
  });
});

test('it sends the message when you press Enter, and clears the box', async () => {
  const ctx = setupTest();

  await ctx.user.type(ctx.box, 'hello{Enter}');

  expect(ctx.onSend).toHaveBeenCalledExactlyOnceWith({ text: 'hello', pasted: [], files: [] });
  expect(ctx.box).toHaveValue('');
});

test('it sends the message without the blank space you typed around it', async () => {
  const ctx = setupTest();

  await ctx.user.type(
    ctx.box,
    '{Shift>}{Enter}{Enter}{/Shift}  hello  {Shift>}{Enter}{/Shift}{Enter}',
  );

  expect(ctx.onSend).toHaveBeenCalledExactlyOnceWith({ text: 'hello', pasted: [], files: [] });
});

test('it keeps a pasted block whole, on the same letters, when blank lines come before it', async () => {
  const ctx = setupTest();

  await ctx.user.type(ctx.box, '{Shift>}{Enter}{Enter}{/Shift}');
  await ctx.user.paste('  pasted  ');
  await ctx.user.keyboard('{Enter}');

  expect(ctx.onSend).toHaveBeenCalledExactlyOnceWith({
    text: '  pasted  ',
    pasted: [{ start: 0, end: 10, source: 'pasted' }],
    files: [],
  });
});

test('it sends nothing when the box holds only blank space', async () => {
  const ctx = setupTest();

  await ctx.user.type(ctx.box, '   {Enter}');

  expect(ctx.onSend).not.toHaveBeenCalled();
});

test('it sends a photo with no words, and takes its preview away', async () => {
  const ctx = setupTest();

  const photo = new File(['courtyard'], 'courtyard.jpg', { type: 'image/jpeg' });

  await ctx.user.upload(ctx.rendered.getByLabelText('Photos'), photo);
  await ctx.rendered.findByRole('img', { name: 'courtyard.jpg' });
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Send' }));

  expect(ctx.onSend).toHaveBeenCalledExactlyOnceWith({ text: '', pasted: [], files: [photo] });
  expect(ctx.rendered.queryByRole('list', { name: 'Attached files' })).toBeNull();
});

test('it sends a recording on Enter, and drops words that are only blank space', async () => {
  const ctx = setupTest();

  const clip = new File(['rain'], 'rain.mp3', { type: 'audio/mpeg' });

  await ctx.user.upload(ctx.rendered.getByLabelText('Recording'), clip);
  await ctx.rendered.findByText('rain.mp3');
  await ctx.user.type(ctx.box, '  {Enter}');

  expect(ctx.onSend).toHaveBeenCalledExactlyOnceWith({ text: '', pasted: [], files: [clip] });
  expect(ctx.rendered.queryByRole('list', { name: 'Attached files' })).toBeNull();
});

test.each([
  ['wren.m4a', 'audio/x-m4a', 'audio/mp4'],
  ['wren.m4a', 'video/mp4', 'audio/mp4'],
  ['wren.wav', 'audio/x-wav', 'audio/wav'],
  ['wren.m4a', '', 'audio/mp4'],
])('it sends a picked %s with the type %p as %s', async (name, type, expected) => {
  const ctx = setupTest();

  await ctx.user.upload(
    ctx.rendered.getByLabelText('Recording'),
    new File(['song'], name, { type }),
  );

  await ctx.rendered.findByText(name);
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Send' }));

  const [sent] = ctx.onSend.mock.calls[0]?.[0].files ?? [];

  expect({ name: sent?.name, type: sent?.type, text: await sent?.text() }).toStrictEqual({
    name,
    type: expected,
    text: 'song',
  });
});

test('it sends the photo as the browser opened it, with the message', async () => {
  const opened = new File(['jpeg'], 'balcony.jpg', { type: 'image/jpeg' });

  const ctx = setupTest({ readPicture: () => Promise.resolve(opened) });

  await ctx.user.upload(
    ctx.rendered.getByLabelText('Photos'),
    new File(['x'], 'balcony.heic', { type: 'image/heic' }),
  );

  await ctx.rendered.findByRole('img', { name: 'balcony.jpg' });
  await ctx.user.type(ctx.box, 'Plants?{Enter}');

  expect(ctx.onSend).toHaveBeenCalledExactlyOnceWith({
    text: 'Plants?',
    pasted: [],
    files: [opened],
  });
});

test('it takes no more than 4 photos from two picks that open at once', async () => {
  const opening = Promise.withResolvers<undefined>();

  const ctx = setupTest({
    readPicture: async (file) => {
      await opening.promise;

      return file;
    },
  });

  await ctx.user.upload(ctx.rendered.getByLabelText('Photos'), [
    new File(['x'], 'hall-1.png', { type: 'image/png' }),
    new File(['x'], 'hall-2.png', { type: 'image/png' }),
    new File(['x'], 'hall-3.png', { type: 'image/png' }),
  ]);

  await ctx.user.upload(ctx.rendered.getByLabelText('Photos'), [
    new File(['x'], 'yard-1.png', { type: 'image/png' }),
    new File(['x'], 'yard-2.png', { type: 'image/png' }),
  ]);

  opening.resolve(undefined);

  await waitFor(() => {
    expect(ctx.rendered.getByRole('button', { name: 'Send' })).toBeEnabled();
  });

  expect(ctx.rendered.getAllByRole('listitem')).toHaveLength(4);
});

test('it holds the message and its words while a photo still opens', async () => {
  const opening = Promise.withResolvers<File>();
  const ctx = setupTest({ readPicture: () => opening.promise });

  await ctx.user.upload(
    ctx.rendered.getByLabelText('Photos'),
    new File(['x'], 'balcony.png', { type: 'image/png' }),
  );

  await ctx.user.type(ctx.box, 'Plants?{Enter}');

  expect(ctx.rendered.getByRole('status')).toHaveTextContent('Preparing attachments…');
  expect(ctx.onSend).not.toHaveBeenCalled();
  expect(ctx.rendered.getByRole('button', { name: 'Send' })).toBeDisabled();
  expect(ctx.box).toHaveValue('Plants?');
});

test('it attaches a photo from the camera', async () => {
  const ctx = setupTest();

  await ctx.user.upload(
    ctx.rendered.getByLabelText('Camera'),
    new File(['x'], 'capture.jpg', { type: 'image/jpeg' }),
  );

  const shown = await ctx.rendered.findByRole('img', { name: 'capture.jpg' });

  expect(shown).toBeVisible();
});

test('it attaches a pasted picture and leaves the words as they were', async () => {
  const ctx = setupTest();

  // happy-dom's DataTransfer takes only its own File, so the paste carries a plain clipboard.
  fireEvent.paste(ctx.box, {
    clipboardData: {
      files: [new File(['x'], 'screenshot.png', { type: 'image/png' })],
      types: ['Files'],
    },
  });

  const shown = await ctx.rendered.findByRole('img', { name: 'screenshot.png' });

  expect(shown).toBeVisible();
  expect(ctx.box).toHaveValue('');
});

test('it attaches a dropped picture', async () => {
  const ctx = setupTest();

  fireEvent.drop(ctx.box, {
    dataTransfer: {
      files: [new File(['x'], 'mockup.png', { type: 'image/png' })],
      types: ['Files'],
    },
  });

  const shown = await ctx.rendered.findByRole('img', { name: 'mockup.png' });

  expect(shown).toBeVisible();
});

test('it attaches a dropped recording', async () => {
  const ctx = setupTest();

  fireEvent.drop(ctx.box, {
    dataTransfer: { files: [new File(['x'], 'memo.m4a')], types: ['Files'] },
  });

  const shown = await ctx.rendered.findByRole('list', { name: 'Attached files' });

  expect(shown).toHaveTextContent('memo.m4a');
});

test('it says why it left a file out', async () => {
  const ctx = setupTest({ readPicture: () => Promise.reject(new Error('no decoder')) });

  await ctx.user.upload(
    ctx.rendered.getByLabelText('Photos'),
    new File(['x'], 'beach.heic', { type: 'image/heic' }),
  );

  const shown = await ctx.rendered.findByRole('status');

  expect(shown).toHaveTextContent('This browser could not open a picture, so it was left out.');
});

test('it sends without a file that you took off', async () => {
  const ctx = setupTest();

  await ctx.user.upload(
    ctx.rendered.getByLabelText('Photos'),
    new File(['x'], 'draft.png', { type: 'image/png' }),
  );

  const remove = await ctx.rendered.findByRole('button', { name: 'Take off draft.png' });

  await ctx.user.click(remove);
  await ctx.user.type(ctx.box, 'Never mind{Enter}');

  expect(ctx.onSend).toHaveBeenCalledExactlyOnceWith({
    text: 'Never mind',
    pasted: [],
    files: [],
  });
});

test('it takes a recording off again', async () => {
  const ctx = setupTest();

  await ctx.user.upload(ctx.rendered.getByLabelText('Recording'), new File(['x'], 'song.mp3'));

  const remove = await ctx.rendered.findByRole('button', { name: 'Take off song.mp3' });

  await ctx.user.click(remove);

  expect(ctx.rendered.queryByRole('list', { name: 'Attached files' })).toBeNull();
});

test('it attaches any file from the File picker and sends its original bytes', async () => {
  const ctx = setupTest();

  const file = new File(['pot,size\nclay,small'], 'pots.csv', { type: 'text/csv' });

  await ctx.user.upload(ctx.rendered.getByLabelText('File'), file);
  await ctx.rendered.findByRole('button', { name: 'Take off pots.csv' });

  expect(ctx.rendered.getByRole('list', { name: 'Attached files' })).toHaveTextContent('19 B');

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Send' }));

  expect(ctx.onSend).toHaveBeenCalledExactlyOnceWith({ text: '', pasted: [], files: [file] });
});

test('it closes attachments on Escape and returns focus to the opener', async () => {
  const ctx = setupTest();
  const attach = ctx.rendered.getByLabelText('Attach or dictate');

  await ctx.user.click(attach);
  await ctx.user.tab();
  await ctx.user.keyboard('{Escape}');

  expect(attach.closest('details')).not.toHaveAttribute('open');
  expect(attach).toHaveFocus();
});

test('it gets attachments out of the way when you return to your draft', async () => {
  const ctx = setupTest();
  const attach = ctx.rendered.getByLabelText('Attach or dictate');

  await ctx.user.type(ctx.box, 'Sunflowers');
  await ctx.user.click(attach);
  await ctx.user.click(ctx.box);

  expect(attach.closest('details')).not.toHaveAttribute('open');
  expect(ctx.box).toHaveFocus();
  expect(ctx.box).toHaveValue('Sunflowers');
});

test('it closes the attachments once you pick a file, so the message shows again', async () => {
  const ctx = setupTest();
  const attach = ctx.rendered.getByLabelText('Attach or dictate');

  await ctx.user.click(attach);

  const before = attach.closest('details')?.open;

  await ctx.user.upload(ctx.rendered.getByLabelText('File'), new File(['x'], 'plan.txt'));
  await ctx.rendered.findByRole('button', { name: 'Take off plan.txt' });

  expect({ before, after: attach.closest('details')?.open }).toStrictEqual({
    before: true,
    after: false,
  });
});

test('it has the voice typing control beside the pickers, which sends no message when you press it', async () => {
  const microphone = buildStubMicrophone({ permission: 'prompt', answer: 'allow' });
  const onSend = mock<(message: ComposedMessage) => void>();
  const user = userEvent.setup();

  const rendered = render(
    <MicrophoneContext value={microphone.microphone}>
      <StatefulComposer onSend={onSend} />
    </MicrophoneContext>,
    { nixie: buildStubNixie({}).nixie },
  );

  await user.type(rendered.getByRole('textbox', { name: 'Message' }), 'Half a thought');

  const turnOn = await rendered.findByRole('button', { name: 'Turn on voice typing' });

  await user.click(turnOn);
  await rendered.findByText('Voice typing on');

  expect(onSend).not.toHaveBeenCalled();
});
