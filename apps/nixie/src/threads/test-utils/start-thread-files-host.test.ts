import { expect, test } from 'bun:test';
import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { startThreadFilesHost } from './start-thread-files-host.ts';

function setupTest() {
  return startThreadFilesHost();
}

test('it opens the files a message names to the thread that gets it', async () => {
  const ctx = await setupTest();
  const picture = await ctx.paint('home');
  const before = await ctx.readName('job', picture);
  const sent = await ctx.sendFrom('home', 'job', 'look', [picture]);
  const after = await ctx.readName('job', picture);

  expect({ before, sent: sent.kind, after }).toStrictEqual({
    before: null,
    sent: 'accepted',
    after: 'beans.png',
  });
});

test("it opens a file inside a nested field of a feature's own message", async () => {
  const ctx = await setupTest();
  const picture = await ctx.paint('home');

  const sent = await ctx.sendParcel('home', 'job', [
    { label: 'seeds' },
    { label: 'poster', picture },
  ]);

  const name = await ctx.readName('job', picture);

  expect({ sent: sent.kind, name }).toStrictEqual({ sent: 'accepted', name: 'beans.png' });
});

test("it keeps nothing of a feature's own message that names a file its sender may not open", async () => {
  const ctx = await setupTest();
  const picture = await ctx.paint('home');
  const sent = await ctx.sendParcel('job', 'home', [{ label: 'poster', picture }]);
  const record = await ctx.readRecord('home');

  expect({ sent, record }).toStrictEqual({
    sent: { kind: 'no-file', fileID: picture },
    record: [],
  });
});

test('it delivers words that leave out their files, and opens nothing', async () => {
  const ctx = await setupTest();
  const sent = await ctx.sendWords('job', 'water the beans');
  const record = await ctx.readRecord('job');
  const opened = await ctx.readOpenedCount();

  expect({ sent: sent.kind, record, opened }).toStrictEqual({
    sent: 'accepted',
    record: [{ text: 'water the beans' }],
    opened: 0,
  });
});

test("it delivers a feature's own message that leaves out its file, and opens nothing", async () => {
  const ctx = await setupTest();
  const sent = await ctx.sendParcel('home', 'job', [{ label: 'seeds' }]);
  const record = await ctx.readRecord('job');
  const opened = await ctx.readOpenedCount();

  expect({ sent: sent.kind, record, opened }).toStrictEqual({
    sent: 'accepted',
    record: [{ box: { items: [{ label: 'seeds' }] } }],
    opened: 0,
  });
});

test('it delivers nothing of a message that names a file its sender may not open', async () => {
  const ctx = await setupTest();
  const mine = await ctx.paint('job');
  const theirs = await ctx.paint('home');
  const sent = await ctx.sendFrom('job', 'home', 'look', [mine, theirs]);
  const record = await ctx.readRecord('home');
  const name = await ctx.readName('home', mine);

  expect({ sent, record, name }).toStrictEqual({
    sent: { kind: 'no-file', fileID: theirs },
    record: [],
    name: null,
  });
});

test('it delivers nothing of a message with more pictures than one takes', async () => {
  const ctx = await setupTest();
  const robin = await ctx.upload('robin.png');
  const wren = await ctx.upload('wren.png');
  const finch = await ctx.upload('finch.png');
  const sent = await ctx.sendAsUser('home', 'birds', [robin, wren, finch]);
  const record = await ctx.readRecord('home');

  expect({ sent, record }).toStrictEqual({
    sent: { kind: 'too-many-files', fileID: finch },
    record: [],
  });
});

test('it brings a late result to the thread that started the one that ended, and opens each of its files that is still there', async () => {
  const ctx = await setupTest();
  const gone = await ctx.paint('job');
  const kept = await ctx.paint('job');

  await ctx.forgetFile(gone);
  await ctx.approveLate([gone, kept], false);

  const transcript = await ctx.readHomeTranscript();

  const names = [await ctx.readName('home', gone), await ctx.readName('home', kept)];

  expect({ transcript, names }).toStrictEqual({
    transcript: [
      `late of another thread: {"kind":"done","value":{"pictures":["${gone}","${kept}"]}}`,
      'ok',
    ],
    names: [null, 'beans.png'],
  });
});

test('it opens no file of a late result that the thread which acted could not open', async () => {
  const ctx = await setupTest();
  const picture = await ctx.upload('wren.png');

  await ctx.approveLate([picture], false);

  const transcript = await ctx.readHomeTranscript();
  const name = await ctx.readName('home', picture);

  expect({ transcript, name }).toStrictEqual({
    transcript: [expect.stringContaining(picture), 'ok'],
    name: null,
  });
});

test('it keeps what a private late result returned out of the message, and opens none of its files', async () => {
  const ctx = await setupTest();
  const picture = await ctx.paint('job');

  await ctx.approveLate([picture], true);

  const transcript = await ctx.readHomeTranscript();
  const name = await ctx.readName('home', picture);

  expect({ transcript, name }).toStrictEqual({
    transcript: ['late of another thread: {"kind":"done","value":null}', 'ok'],
    name: null,
  });
});

test('it keeps why a private call failed once you approved it out of the message', async () => {
  const ctx = await setupTest();

  await ctx.approveLate([], true);

  const stored = await ctx.readStoredMessages();

  expect(stored).toStrictEqual([
    {
      kind: 'present',
      payload: {
        type: 'threads.lateResult',
        value: {
          key: null,
          operation: 'post.collect',
          result: {
            kind: 'failed',
            actionID: expect.any(String),
            reason: 'The reason is private.',
            isPrivate: true,
          },
          question: { shortID: expect.any(String), approvedAtMs: expect.any(Number) },
        },
      },
    },
  ]);
});

test('it keeps why a private call was refused out of the message', async () => {
  const ctx = await setupTest();

  await ctx.tellLate({
    kind: 'refused',
    actionID: toTagged('action-1'),
    refusal: { note: 'the harbour key is bent' },
    sentence: 'The harbour key is bent.',
    isPrivate: true,
  });

  const stored = await ctx.readStoredMessages();

  expect(stored).toStrictEqual([
    {
      kind: 'present',
      payload: {
        type: 'threads.lateResult',
        value: {
          key: null,
          operation: 'post.collect',
          result: { kind: 'refused', actionID: 'action-1', refusal: null, isPrivate: true },
        },
      },
    },
  ]);
});

test('it keeps why a private send failed out of the message', async () => {
  const ctx = await setupTest();

  await ctx.tellLate({
    kind: 'sent',
    actionID: toTagged('action-1'),
    outcome: { kind: 'failed', reason: 'the post office at the harbour is shut' },
    isPrivate: true,
  });

  const stored = await ctx.readStoredMessages();

  expect(stored).toStrictEqual([
    {
      kind: 'present',
      payload: {
        type: 'threads.lateResult',
        value: {
          key: null,
          operation: 'post.collect',
          result: {
            kind: 'sent',
            actionID: 'action-1',
            outcome: { kind: 'failed', reason: 'The reason is private.' },
            isPrivate: true,
          },
        },
      },
    },
  ]);
});

test('it takes the uploads of a refused message in the next one', async () => {
  const ctx = await setupTest();
  const robin = await ctx.upload('robin.png');
  const wren = await ctx.upload('wren.png');
  const finch = await ctx.upload('finch.png');

  await ctx.sendAsUser('home', 'birds', [robin, wren, finch]);

  const sent = await ctx.sendAsUser('home', 'birds', [robin, wren]);
  const name = await ctx.readName('home', wren);

  expect({ sent: sent.kind, name }).toStrictEqual({ sent: 'accepted', name: 'wren.png' });
});

test('it answers a repeated key with the first message once its file was forgotten', async () => {
  const ctx = await setupTest();
  const picture = await ctx.paint('home');
  const first = await ctx.sendFrom('home', 'job', 'look', [picture]);
  const forgotten = await ctx.forgetFile(picture);
  const repeat = await ctx.sendFrom('home', 'job', 'look', [picture]);

  expect({ forgotten: forgotten.kind, repeat }).toStrictEqual({
    forgotten: 'done',
    repeat: {
      kind: 'accepted',
      messageID: first.kind === 'accepted' ? first.messageID : '',
      wakes: true,
      isRepeat: true,
    },
  });
});

test('it keeps the words of a message whose file was forgotten', async () => {
  const ctx = await setupTest();
  const picture = await ctx.paint('home');

  await ctx.sendFrom('home', 'job', 'look', [picture]);
  await ctx.forgetFile(picture);

  const record = await ctx.readRecord('job');
  const name = await ctx.readName('job', picture);

  expect({ record, name }).toStrictEqual({
    record: [{ text: 'look', fileIDs: [picture] }],
    name: null,
  });
});

test('it forgets an upload with the message that brought it, and keeps a file made elsewhere', async () => {
  const ctx = await setupTest();
  const painted = await ctx.paint('job');
  const uploaded = await ctx.upload('wren.png');
  const sent = await ctx.sendAsUser('home', 'both', [painted, uploaded]);

  invariant(sent.kind === 'accepted', 'the message was sent');

  await ctx.forgetMessage('home', sent.messageID);

  const names = [await ctx.readName('home', painted), await ctx.readName('home', uploaded)];

  expect(names).toStrictEqual(['beans.png', null]);
});

test('it opens nothing for a firing whose file the source may not hand on, marks the wait, and lets the source go on', async () => {
  const ctx = await setupTest();
  const picture = await ctx.paint('home');

  await ctx.setWait();

  const fired = await ctx.fire('parcel-1', picture);
  const thread = await ctx.readThread('post/shelf');
  const wait = await ctx.readWait();

  expect({ fired, thread, wait: wait?.broken, broken: ctx.broken }).toStrictEqual({
    fired: 'committed',
    thread: null,
    wait: 'refused',
    broken: [{ key: 'shelf', waitID: expect.any(String), reason: 'refused' }],
  });
});

test('it opens a file that the source saved to the thread its firing opens', async () => {
  const ctx = await setupTest();

  await ctx.setWait();

  const picture = await ctx.fireSaved('parcel-1');
  const name = await ctx.readName('post/shelf', picture);

  expect({ name, broken: ctx.broken }).toStrictEqual({ name: 'stamp.png', broken: [] });
});
