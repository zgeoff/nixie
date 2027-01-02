import { Badge, Inline } from '@heynixie/design-system';
import type { ReactNode } from 'react';

interface NoteTagsProps {
  readonly tags: readonly string[];
}

export function NoteTags(props: NoteTagsProps): ReactNode {
  return props.tags.length === 0 ? null : (
    <Inline aria-label="Tags" gap="tight" role="group">
      {props.tags.map((tag) => (
        <Badge key={tag} tone="plain">
          {tag}
        </Badge>
      ))}
    </Inline>
  );
}
