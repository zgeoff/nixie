import { WIDGET_LIMITS } from '../constants.ts';

export interface PageFile {
  readonly path: string;

  // null for a file that holds no script and no style
  readonly text: string | null;
}

export interface PageSource {
  readonly entry: string;
  readonly html: string;
  readonly files: readonly PageFile[];

  // the paths in each declared package, by its name and version
  readonly packages: ReadonlyMap<string, ReadonlySet<string>>;
}

// Why the page of a widget would not work on a screen: a tag that it may not have, or a file that it
// names and nixie doesn't hold.
export function listPageProblems(source: PageSource): readonly string[] {
  const read = [
    collectMarkup(source.entry, source.html),
    ...source.files.map((file) => collectText(file)),
  ];

  const missing = read
    .flatMap((part) => part.references)
    .filter((reference) => !isHeld(reference, source))
    .map((reference) => `${reference.from}: the widget has no file ${reference.path}`);

  const isTooLong = source.html.length > WIDGET_LIMITS.htmlChars;

  return [
    ...new Set([
      ...(isTooLong ? [`${source.entry}: the page is longer than 200,000 characters`] : []),
      ...read.flatMap((part) => part.problems),
      ...missing,
    ]),
  ];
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
  return { references: paths.map((path) => ({ from, path, isImport })), problems: [] };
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

// Reads the address as the browser will, from the folder of the file that names it, so a coded path
// is judged by the file that it opens.
function isHeld(reference: Reference, source: PageSource): boolean {
  const path = reference.path;

  if (!reference.isImport && /^(?:data:|#)/iu.test(path)) {
    return true;
  }

  if (reference.isImport && !/^\.{0,2}\//u.test(path)) {
    return false;
  }

  const base =
    ROOT +
    reference.from
      .split('/')
      .map((part) => encodeURIComponent(part))
      .join('/');

  if (!URL.canParse(path, base)) {
    return false;
  }

  const url = new URL(path, base);

  const opened = url.href.startsWith(ROOT) ? parsePath(url.pathname) : null;

  return (
    opened !== null &&
    (source.files.some((file) => file.path === opened) ||
      [...source.packages].some(
        ([spec, paths]) =>
          opened.startsWith(`packages/${spec}/`) &&
          paths.has(opened.slice(`packages/${spec}/`.length)),
      ))
  );
}

function parsePath(pathname: string): string | null {
  try {
    return decodeURIComponent(pathname.slice('/files/'.length));
  } catch {
    return null;
  }
}
