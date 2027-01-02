import { css } from '@heynixie/design-system/css';
import type { ComponentProps, ReactNode } from 'react';
import { createContext, use, useId } from 'react';
import type { ExtraProps } from 'react-markdown';
import Markdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { SourceCode } from './source-code.tsx';

export interface ReplyTextProps {
  readonly text: string;
  readonly preserveLines?: boolean;

  // Draws the stored image that an `image:<short ID>` source names. Without it, every image
  // renders as a link, as in a reply.
  readonly renderStoredImage?: ((image: string, alt: string) => ReactNode) | undefined;
}

const reply = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
  minWidth: '0',
  whiteSpace: 'normal',
  overflowWrap: 'anywhere',
  '&[data-lines] :is(blockquote, pre, th), &[data-lines] :not(pre) > code, & blockquote :is(code, pre)':
    {
      backgroundColor: 'bg.card',
    },
  '& a': { color: 'link', textDecoration: 'underline' },
  '& code': { fontFamily: 'mono', fontSize: 'sm' },
  '& :not(pre) > code': {
    backgroundColor: 'bg.slip',
    borderRadius: '5px',
    paddingInline: '1',
    paddingBlock: '1px',
  },
  '& h1, & h2': { textStyle: 'listTitle', _phone: { textStyle: 'listTitlePhone' } },
  '& h3, & h4': { textStyle: 'panelTitle' },
  '& :is(h1, h2, h3, h4):not(:first-child)': { marginTop: '2' },
  '& blockquote': {
    backgroundColor: 'bg.slip',
    borderRadius: 'block',
    padding: '3',
    '& > * + *': { marginTop: '2' },
  },
  '& ol': { listStyleType: 'decimal', paddingInlineStart: '6' },
  '& pre': {
    backgroundColor: 'bg.slip',
    borderRadius: 'block',
    overflowX: 'auto',
    padding: '3',
    whiteSpace: 'pre',
  },
  '& table': {
    borderCollapse: 'collapse',
    width: 'full',
    overflowWrap: 'normal',
    fontVariantNumeric: 'tabular-nums',
    fontSize: 'sm',
  },
  '& td, & th': {
    paddingInline: { base: '2', md: '3' },
    paddingBlock: '2',
    textAlign: 'start',
    verticalAlign: 'top',
  },
  '& th': { backgroundColor: 'bg.slip', textStyle: 'menuGroup', whiteSpace: 'nowrap' },
  '& tbody tr + tr': { borderTopWidth: '1px', borderColor: 'border.hairline' },
  '& ul': { listStyleType: 'disc', paddingInlineStart: '6' },
  '& li + li': { marginTop: '1' },
  '& li > :is(ol, ul)': { marginTop: '1' },
  '& hr': { borderColor: 'border.hairline' },
});

const StoredImageRenderer = createContext<ReplyTextProps['renderStoredImage']>(undefined);
const FootnoteLabel = createContext('');

// A reply can quote fetched web text, so raw HTML never becomes markup, and an outside link opens
// in a new tab with no opener and no referrer.
export function ReplyText(props: ReplyTextProps): ReactNode {
  const prefix = useId();

  return (
    <div className={reply} data-lines={props.preserveLines === true ? '' : undefined}>
      <StoredImageRenderer value={props.renderStoredImage}>
        <FootnoteLabel value={`${prefix}-footnotes`}>
          <Markdown
            components={{
              // oxlint-disable-next-line id-length -- react-markdown keys each component by its HTML tag, here `a`
              a: ReplyLink,
              // oxlint-disable-next-line id-length -- react-markdown keys each component by its HTML tag, here `p`
              p: ReplyParagraph,
              img: ReplyImage,
              table: ReplyTable,
              h2: ReplyHeading,
              code: ReplyCode,
              li: ReplyListItem,
              input: ReplyTick,
            }}
            remarkPlugins={
              props.preserveLines === true ? [remarkGfm, buildMessageTransform] : [remarkGfm]
            }
            remarkRehypeOptions={{ clobberPrefix: `${prefix}-` }}
            urlTransform={transformURL}
          >
            {props.text}
          </Markdown>
        </FootnoteLabel>
      </StoredImageRenderer>
    </div>
  );
}

const InsideLink = createContext(false);

// react-markdown blanks a URL whose protocol it does not allow, such as javascript:.
function ReplyLink(props: ComponentProps<'a'>): ReactNode {
  if (props.href === undefined || props.href === '') {
    return <span>{props.children}</span>;
  }

  if (props.href.startsWith('#')) {
    return (
      <a
        aria-describedby={
          props['aria-describedby'] === 'footnote-label'
            ? use(FootnoteLabel)
            : props['aria-describedby']
        }
        aria-label={props['aria-label']}
        data-footnote-backref={readDataProp(props, 'data-footnote-backref')}
        data-footnote-ref={readDataProp(props, 'data-footnote-ref')}
        href={props.href}
        id={props.id}
      >
        <InsideLink value>{props.children}</InsideLink>
      </a>
    );
  }

  return (
    <a href={props.href} id={props.id} rel="noopener noreferrer" target="_blank">
      <InsideLink value>{props.children}</InsideLink>
    </a>
  );
}

// The renderer marks a footnote's links with data attributes, which the element's props type
// leaves out.
function readDataProp(props: object, name: string): unknown {
  const value: unknown = Reflect.get(props, name);

  return value;
}

const storedImagePrefix = 'image:';

// A stored image can stand beside the reason it did not load, and HTML allows no such block in a
// paragraph.
function ReplyParagraph(props: ComponentProps<'p'> & ExtraProps): ReactNode {
  const hasStoredImage = props.node?.children.some(
    (child) =>
      child.type === 'element' &&
      child.tagName === 'img' &&
      String(child.properties.src).startsWith(storedImagePrefix),
  );

  return hasStoredImage === true ? <div>{props.children}</div> : <p>{props.children}</p>;
}

// An image would load from wherever the reply points, so it renders as a link. HTML breaks an
// anchor nested in another anchor, so inside a link the image renders as its label alone. Only a
// stored image, which the caller draws, is no link.

function ReplyImage(props: ComponentProps<'img'>): ReactNode {
  const label = `image: ${props.alt ?? 'untitled'}`;
  const renderStoredImage = use(StoredImageRenderer);
  const source = typeof props.src === 'string' ? props.src : '';

  if (source.startsWith(storedImagePrefix)) {
    return renderStoredImage === undefined
      ? label
      : renderStoredImage(source.slice(storedImagePrefix.length), props.alt ?? '');
  }

  if (use(InsideLink)) {
    return label;
  }

  return (
    <ReplyLink href={typeof props.src === 'string' ? props.src : undefined}>{label}</ReplyLink>
  );
}

const tableFrame = css({
  borderColor: 'border.hairline',
  borderRadius: 'block',
  borderWidth: '1px',
  maxWidth: 'full',
  minWidth: '0',
  overflowX: 'auto',
});

function ReplyTable(props: ComponentProps<'table'>): ReactNode {
  return (
    <div className={tableFrame} role="region" aria-label="Table" tabIndex={0}>
      <table>{props.children}</table>
    </div>
  );
}

// The renderer prefixes the reference and its destination but gives every footnote list the same label ID.
function ReplyHeading(props: ComponentProps<'h2'>): ReactNode {
  return (
    <h2 id={props.id === 'footnote-label' ? use(FootnoteLabel) : props.id}>{props.children}</h2>
  );
}

function ReplyCode(props: ComponentProps<'code'>): ReactNode {
  const language = props.className?.match(/^language-(?<name>\S+)/u)?.groups?.['name'];

  return language === undefined || typeof props.children !== 'string' ? (
    <code>{props.children}</code>
  ) : (
    <SourceCode text={props.children} language={language} />
  );
}

const TaskWords = createContext('');

// The renderer draws a task's box beside its words, and gives the box no name.
function ReplyListItem(props: ComponentProps<'li'> & ExtraProps): ReactNode {
  const isTask = props.className?.split(' ').includes('task-list-item') === true;
  const words = (props.node?.children ?? []).map((child) => collectItemWords(child)).join('');

  return (
    <TaskWords value={isTask ? words.replaceAll(/\s+/gu, ' ').trim() : ''}>
      <li className={props.className} id={props.id}>
        {props.children}
      </li>
    </TaskWords>
  );
}

type ItemNode = NonNullable<ExtraProps['node']>['children'][number];

// The words of one list item, without those of a list inside it.
function collectItemWords(node: ItemNode): string {
  if (node.type === 'text') {
    return node.value;
  }

  if (node.type !== 'element' || node.tagName === 'ol' || node.tagName === 'ul') {
    return '';
  }

  return node.tagName === 'img'
    ? String(node.properties.alt ?? '')
    : node.children.map((child) => collectItemWords(child)).join('');
}

function ReplyTick(props: ComponentProps<'input'>): ReactNode {
  const words = use(TaskWords);

  return (
    <input
      aria-label={words === '' ? 'Task' : words}
      checked={props.checked}
      disabled
      readOnly
      type="checkbox"
    />
  );
}

interface MessageNode {
  readonly type: string;
  readonly value?: string;
  children?: MessageNode[];
}

interface MessageFile {
  readonly toString: () => string;
}

// Markdown hides unused definitions. A message made entirely of them still has to say something.
function buildMessageTransform(): (tree: MessageNode, file: MessageFile) => void {
  return (tree, file) => {
    if (
      tree.children?.every(
        (part) => part.type === 'definition' || part.type === 'footnoteDefinition',
      ) === true
    ) {
      tree.children = [{ type: 'paragraph', children: [{ type: 'text', value: file.toString() }] }];
    }

    preserveMessageLines(tree);
  };
}

// Split only prose. Code, explicit breaks and the spacing between list items have their own rules.
function preserveMessageLines(node: MessageNode): void {
  if (node.children === undefined) {
    return;
  }

  node.children = node.children.flatMap((part) => {
    if (part.type !== 'text' || part.value === undefined || !/[\n\r]/u.test(part.value)) {
      preserveMessageLines(part);

      return part;
    }

    return part.value.split(/\r\n?|\n/u).flatMap((value, index) => {
      const text = { type: 'text', value };

      return index === 0 ? [text] : [{ type: 'break' }, text];
    });
  });
}

interface URLNode {
  readonly tagName?: string;
}

// An image source with the image: scheme survives only on an image, so a link never takes it.
function transformURL(url: string, key: string, node: URLNode): string {
  if (key === 'src' && node.tagName === 'img' && url.startsWith(storedImagePrefix)) {
    return url;
  }

  return defaultUrlTransform(url);
}
