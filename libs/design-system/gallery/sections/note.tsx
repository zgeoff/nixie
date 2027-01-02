import type { ReactNode } from 'react';
import { ErrorNote, Note, Stack, TextLink } from '../../src/index.ts';

export default function NoteSection(): ReactNode {
  return (
    <Stack>
      <Note>
        Last watered on Sunday. <TextLink href="#note">See the log</TextLink>
      </Note>
      <ErrorNote>The bed was not watered. The tap is off.</ErrorNote>
    </Stack>
  );
}
