import { expect, test } from 'bun:test';
import { findDroppedAudioEventID } from './find-dropped-audio-event-id';

test.each([
  [
    'an owner message in the inbox',
    [
      {
        role: 'user',
        content: `<owner-message id="41" from="Robin">\nListen\n<dropped-audio id="a1b2" n="1" name="harbour.mp3" duration="1:00"/>\n</owner-message>`,
      },
    ],
    '41',
  ],
  [
    'a history line, in a block of text',
    [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: `[#37 · 08:00] owner: What is this?\n<dropped-audio id="a1b2" n="1" name="harbour.mp3" duration="1:00"/>`,
          },
        ],
      },
    ],
    '37',
  ],
  [
    'the newest of 2 messages that carry a file',
    [
      {
        role: 'user',
        content: `[#12 · 08:00] owner: first\n<dropped-audio id="a1b2" n="1" name="harbour.mp3" duration="1:00"/>`,
      },
      {
        role: 'user',
        content: `<owner-message id="19" from="Robin">\nagain\n<dropped-audio id="a1b2" n="1" name="harbour.mp3" duration="1:00"/>\n</owner-message>`,
      },
    ],
    '19',
  ],
  [
    'a message with no file after one with a file',
    [
      {
        role: 'user',
        content: `[#12 · 08:00] owner: first\n<dropped-audio id="a1b2" n="1" name="harbour.mp3" duration="1:00"/>`,
      },
      { role: 'user', content: '<owner-message id="19" from="Robin">\nno file\n</owner-message>' },
    ],
    '12',
  ],
])('#findDroppedAudioEventID finds the ID in %s', (_name, messages, eventID) => {
  expect(findDroppedAudioEventID({ messages })).toBe(eventID);
});

test('#findDroppedAudioEventID returns null when no message carries a marker', () => {
  expect(
    findDroppedAudioEventID({
      messages: [
        { role: 'user', content: '<owner-message id="19" from="Robin">\nhi\n</owner-message>' },
      ],
    }),
  ).toBeNull();
});
