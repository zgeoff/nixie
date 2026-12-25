import { expect, test } from 'bun:test';
import { buildImageReplies } from './build-image-replies.ts';
import { buildScriptedBody } from './test-utils/build-scripted-body.ts';
import { getReplyContent } from './test-utils/get-reply-content.ts';

test('it draws, then edits, names and pins the picture that each result named', () => {
  const replies = buildImageReplies({
    prompt: 'a heron',
    edit: 'a stormy sky',
    pinAs: 'Storm',
    profile: 'google',
  });

  const drawn = {
    name: 'images_draw',
    input: { prompt: 'a heron' },
    result: '{"imageID":"img_heron"}',
  };

  const edited = {
    name: 'images_draw',
    input: { prompt: 'a stormy sky' },
    result: '{"imageID":"img_storm"}',
  };

  const bodies = [[], [drawn], [drawn, edited], [drawn, edited]].map((calls) =>
    buildScriptedBody(calls),
  );

  expect(replies.map((reply, index) => getReplyContent(reply, bodies[index] ?? {}))).toStrictEqual([
    { name: 'images_draw', input: { prompt: 'a heron', profile: 'google' } },
    {
      name: 'images_draw',
      input: { prompt: 'a stormy sky', fromImageID: 'img_heron', profile: 'google' },
    },
    { name: 'images_name', input: { imageID: 'img_storm', name: 'Storm' } },
    { name: 'images_pin', input: { imageID: 'img_storm' } },
  ]);
});

test('it brings a file in, then edits what the import named', () => {
  const replies = buildImageReplies({ file: 'fle_fence', edit: 'a cartoon' });

  const body = buildScriptedBody([
    {
      name: 'images_import',
      input: { fileID: 'fle_fence' },
      result: '{"imageID":"img_fence"}',
    },
  ]);

  expect(replies.map((reply) => getReplyContent(reply, body))).toStrictEqual([
    { name: 'images_import', input: { fileID: 'fle_fence' } },
    { name: 'images_draw', input: { prompt: 'a cartoon', fromImageID: 'img_fence' } },
  ]);
});

test('it fails the edit when the drawing named no picture', () => {
  const [, edit] = buildImageReplies({ prompt: 'a heron', edit: 'a stormy sky' });

  const body = buildScriptedBody([
    { name: 'images_draw', input: { prompt: 'a heron' }, result: 'the provider refused it' },
  ]);

  expect(() => edit && getReplyContent(edit, body)).toThrow('names no picture');
});
