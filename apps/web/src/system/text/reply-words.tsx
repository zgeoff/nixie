import type { ComponentProps, ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

interface ReplyWordsProps {
  readonly text: string;
}

// The words of a reply on one run of text, for an excerpt that has no room for its headings, tables
// and links.
export function ReplyWords(props: ReplyWordsProps): ReactNode {
  return (
    <Markdown
      allowedElements={['img']}
      components={{ img: ImageWords }}
      remarkPlugins={[remarkGfm]}
      unwrapDisallowed
    >
      {props.text}
    </Markdown>
  );
}

function ImageWords(props: ComponentProps<'img'>): ReactNode {
  return props.alt;
}
