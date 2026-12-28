import { expect, test } from 'bun:test';
import type { HeldFile } from './create-held-files.ts';
import { isOwnUpload } from './is-own-upload.ts';

test.each([
  {
    title: 'its own thread',
    sent: [
      { type: 'desk.thread', id: 'a' },
      { type: 'desk.agent', id: 'scout' },
    ],
    asks: [
      { type: 'desk.thread', id: 'a' },
      { type: 'desk.agent', id: 'scout' },
    ],
    isOwn: true,
  },
  {
    title: 'a later run of its thread',
    sent: [
      { type: 'desk.thread', id: 'a' },
      { type: 'desk.run', id: 'run-1' },
    ],
    asks: [
      { type: 'desk.thread', id: 'a' },
      { type: 'desk.run', id: 'run-2' },
    ],
    isOwn: true,
  },
  {
    title: "a script of its thread's, which names the script's thread first",
    sent: [{ type: 'desk.thread', id: 'a' }],
    asks: [
      { type: 'desk.thread', id: 'b' },
      { type: 'desk.thread', id: 'a' },
    ],
    isOwn: true,
  },
  {
    title: "another thread that shares the actor's lifetime",
    sent: [
      { type: 'desk.thread', id: 'a' },
      { type: 'desk.agent', id: 'scout' },
    ],
    asks: [
      { type: 'desk.thread', id: 'b' },
      { type: 'desk.agent', id: 'scout' },
    ],
    isOwn: false,
  },
  {
    title: 'another thread that shares a grant and a run',
    sent: [
      { type: 'desk.thread', id: 'a' },
      { type: 'desk.grant', id: 'errands' },
      { type: 'desk.run', id: 'run-1' },
    ],
    asks: [
      { type: 'desk.thread', id: 'b' },
      { type: 'desk.grant', id: 'errands' },
      { type: 'desk.run', id: 'run-1' },
    ],
    isOwn: false,
  },
  { title: 'no thread', sent: [{ type: 'desk.thread', id: 'a' }], asks: [], isOwn: false },
  {
    title: 'the session that sent it',
    sent: [{ type: 'desk.session', id: 'phone' }],
    asks: [{ type: 'desk.session', id: 'phone' }],
    isOwn: true,
  },
  {
    title: 'another session that shares a grant',
    sent: [
      { type: 'desk.session', id: 'phone' },
      { type: 'desk.grant', id: 'errands' },
    ],
    asks: [
      { type: 'desk.session', id: 'laptop' },
      { type: 'desk.grant', id: 'errands' },
    ],
    isOwn: false,
  },
  {
    title: 'any work, when it was sent with no cause',
    sent: [],
    asks: [{ type: 'desk.thread', id: 'a' }],
    isOwn: true,
  },
])('it says whether an upload is the own of $title', (row) => {
  const actor = { id: 'assistant', label: 'the assistant' };

  const held: HeldFile = {
    key: new Uint8Array(),
    name: 'robin.png',
    mediaType: 'image/png',
    ruleType: 'image/png',
    bytes: 1,
    durationMs: null,
    action: { actor, cause: row.sent },
    isUpload: true,
    isStored: true,
  };

  const isOwn = isOwnUpload(held, { actor, cause: row.asks }, 'desk.thread');

  expect(isOwn).toBe(row.isOwn);
});

test.each([
  { title: 'another actor', actorID: 'user', isUpload: true, isStored: true },
  { title: 'a file that a feature staged', actorID: 'assistant', isUpload: false, isStored: true },
  { title: 'bytes still coming', actorID: 'assistant', isUpload: true, isStored: false },
])('it takes $title for no own upload', (row) => {
  const actor = { id: 'assistant', label: 'the assistant' };

  const held: HeldFile = {
    key: new Uint8Array(),
    name: 'robin.png',
    mediaType: 'image/png',
    ruleType: 'image/png',
    bytes: 1,
    durationMs: null,
    action: { actor, cause: [{ type: 'desk.thread', id: 'a' }] },
    isUpload: row.isUpload,
    isStored: row.isStored,
  };

  const isOwn = isOwnUpload(
    held,
    { actor: { id: row.actorID, label: row.actorID }, cause: [{ type: 'desk.thread', id: 'a' }] },
    'desk.thread',
  );

  expect(isOwn).toBe(false);
});
