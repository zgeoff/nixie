import type { StoryNixie } from './types.ts';

// Connects the mailbox of the story's mail service, or gives it its token again.
export async function writeStoryMailbox(nixie: StoryNixie): Promise<void> {
  await nixie.act('mail.connect', {
    address: nixie.mailbox.address,
    token: nixie.mailbox.token,
  });
}
