import { expect, onTestFinished, test } from 'bun:test';
import { startStandInFastmail } from '@heynixie/mailhost-fastmail/test-utils';
import { buildMailStandIns } from './build-mail-stand-ins.ts';

test('it names the real places of the service, and has each answered by the stand-in', () => {
  const mailbox = startStandInFastmail();

  onTestFinished(() => mailbox.stop());

  const standIns = buildMailStandIns(mailbox);

  expect({ standIns, names: mailbox.behaviour.names }).toStrictEqual({
    standIns: {
      'https://api.fastmail.com': mailbox.origin,
      'https://www.fastmailusercontent.com': mailbox.origin,
    },
    names: {
      api: 'https://api.fastmail.com',
      download: 'https://www.fastmailusercontent.com',
    },
  });
});
