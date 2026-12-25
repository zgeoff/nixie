import { WIDGET_LIMITS } from '../constants.ts';
import type { PageNeeds } from './constants.ts';
import { PACKAGES } from './constants.ts';
import { formatMissing } from './format-missing.ts';

export interface PageFile {
  readonly path: string;

  // null for a file that holds no script and no style
  readonly text: string | null;
}

export interface PageSource {
  readonly entry: string;

  // null for a page that doesn't open
  readonly html: string | null;
  readonly files: readonly PageFile[];
}

// What the page of a widget needs to work on a screen: what is wrong with it already, such as a tag that
// it may not have or a file that the widget lacks, and each file that it loads from a package.
export function collectPageNeeds(source: PageSource): PageNeeds {
  const read = [
    ...(source.html === null ? [] : [collectMarkup(source.entry, source.html)]),
    ...source.files.map((file) => collectText(file)),
  ];

  const paths = new Set(source.files.map((file) => file.path));

  const missing: string[] = [];

  const packageFiles = new Map<string, PageNeeds['packageFiles'][number]>();

  for (const reference of read.flatMap((part) => part.references)) {
    const from = reference.from;
    const path = reference.path;
    const opened = pickOpened(reference);

    if (opened?.startsWith(PACKAGES) === true && !paths.has(opened)) {
      packageFiles.set(JSON.stringify([from, path]), { from, path, opened });
    } else if (opened === null || !paths.has(opened)) {
      missing.push(formatMissing(from, path));
    }
  }

  const isTooLong = (source.html ?? '').length > WIDGET_LIMITS.htmlChars;

  return {
    problems: [
      ...new Set([
        ...(isTooLong ? [`${source.entry}: the page is longer than 200,000 characters`] : []),
        ...read.flatMap((part) => part.problems),
        ...missing,
      ]),
    ],
    packageFiles: [...packageFiles.values()],
  };
}

interface Reference {
  readonly from: string;
  readonly path: string;
  readonly isImport: boolean;
}

interface Collected {
  readonly references: readonly Reference[];
  readonly problems: readonly string[];
}

const BLOCKED_TAGS = 'link, iframe, frame, object, embed, base';

function collectMarkup(from: string, html: string): Collected {
  const parts: Collected[] = [];
  const text = { script: '', style: '', isScript: false };

  new HTMLRewriter()
    .on(BLOCKED_TAGS, {
      element: (element) => {
        parts.push({
          references: [],
          problems: [`${from}: a page can't have the tag ${element.tagName.toLowerCase()}`],
        });
      },
    })
    .on('script[src], img[src], source[src], video[src], audio[src]', {
      element: (element) => {
        parts.push(toReferences(from, [element.getAttribute('src') ?? ''], false));
      },
    })
    .on('script', {
      element: (element) => {
        const type = element.getAttribute('type') ?? '';

        text.isScript = type === '' || type === 'module' || type.endsWith('/javascript');
        text.script = '';
      },
      text: (chunk) => {
        text.script += chunk.text;

        if (chunk.lastInTextNode && text.isScript) {
          parts.push(collectImports(from, text.script));
        }
      },
    })
    .on('style', {
      text: (chunk) => {
        text.style += chunk.text;

        if (chunk.lastInTextNode) {
          parts.push(collectStyles(from, text.style));

          text.style = '';
        }
      },
    })
    .on('[style]', {
      element: (element) => {
        parts.push(collectStyles(from, element.getAttribute('style') ?? ''));
      },
    })
    .transform(html);

  return {
    references: parts.flatMap((part) => part.references),
    problems: parts.flatMap((part) => part.problems),
  };
}

function toReferences(from: string, paths: readonly string[], isImport: boolean): Collected {
  // Data inside the page, and a part of it, open no file.
  const opening = paths.filter((path) => isImport || !/^(?:data:|#)/iu.test(path));

  return { references: opening.map((path) => ({ from, path, isImport })), problems: [] };
}

function collectImports(from: string, script: string): Collected {
  try {
    const imports = new Bun.Transpiler({ loader: 'js' }).scanImports(script);

    const paths = imports
      .filter((entry) => entry.kind === 'import-statement' || entry.kind === 'dynamic-import')
      .map((entry) => entry.path);

    return toReferences(from, paths, true);
  } catch {
    return { references: [], problems: [`${from}: a script does not parse`] };
  }
}

const STYLE_ADDRESS =
  /(?:url\(\s*|@import\s+(?=["']))(?:"(?<double>[^"]+)"|'(?<single>[^']+)'|(?<bare>[^\s)]+))/giu;

function collectStyles(from: string, style: string): Collected {
  const paths = [...style.matchAll(STYLE_ADDRESS)].map((match) => {
    const groups = match.groups;

    return groups?.['double'] ?? groups?.['single'] ?? groups?.['bare'] ?? '';
  });

  return toReferences(from, paths, false);
}

function collectText(file: PageFile): Collected {
  if (file.text === null) {
    return { references: [], problems: [] };
  }

  return /\.css$/iu.test(file.path)
    ? collectStyles(file.path, file.text)
    : collectImports(file.path, file.text);
}

const ROOT = 'https://widget.invalid/files/';

// The path inside the widget that a browser opens for the address, read from the folder of the file that
// names it, so a coded path is judged by the file that it opens. Null for one outside the widget.
function pickOpened(reference: Reference): string | null {
  const path = reference.path;

  if (reference.isImport && !/^\.{0,2}\//u.test(path)) {
    return null;
  }

  const base =
    ROOT +
    reference.from
      .split('/')
      .map((part) => encodeURIComponent(part))
      .join('/');

  if (!URL.canParse(path, base)) {
    return null;
  }

  const url = new URL(path, base);

  return url.href.startsWith(ROOT) ? parsePath(url.pathname) : null;
}

function parsePath(pathname: string): string | null {
  try {
    return decodeURIComponent(pathname.slice('/files/'.length));
  } catch {
    return null;
  }
}
