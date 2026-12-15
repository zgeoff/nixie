import { devicePagePaths } from '@heynixie/contract';
import type { RegionContent } from '@heynixie/contract';

type Page = Extract<RegionContent, { kind: 'html' }>;

interface Reference {
  readonly from: string;
  readonly path: string;
  readonly isImport: boolean;
}

type PackageFiles = ReadonlyMap<string, readonly string[]>;

export function validateWidgetAssets(content: Page, packageFiles?: PackageFiles): string[] {
  const widget = content.widget;

  if (widget === undefined) {
    return [];
  }

  const paths = new Set(widget.files.map((file) => file.path));

  const errors: string[] = [];
  const references: Reference[] = [];

  collectMarkup(widget.entry, content.html, references, errors);

  for (const file of widget.files) {
    if (/\.(?:m?js|cjs)$/iu.test(file.path)) {
      collectImports(file.path, Buffer.from(file.base64, 'base64').toString(), references, errors);
    } else if (/\.css$/iu.test(file.path)) {
      collectStyles(file.path, Buffer.from(file.base64, 'base64').toString(), references);
    }
  }

  for (const reference of references) {
    if (!isDeclared(reference, paths, content.packages ?? [], packageFiles)) {
      errors.push(`${reference.from}: missing or undeclared file ${reference.path}`);
    }
  }

  return [...new Set(errors)];
}

function collectMarkup(
  from: string,
  html: string,
  references: Reference[],
  errors: string[],
): void {
  let script = '';
  let style = '';
  let isScript = false;

  new HTMLRewriter()
    .on('script[src], img[src], source[src]', {
      element(element) {
        const path = element.getAttribute('src');

        if (path !== null) {
          references.push({ from, path, isImport: false });
        }
      },
    })
    .on('script', {
      element(element) {
        const type = element.getAttribute('type') ?? '';

        isScript = type === '' || type === 'module' || type.endsWith('/javascript');
        script = '';
      },
      text(chunk) {
        script += chunk.text;

        if (chunk.lastInTextNode && isScript) {
          collectImports(from, script, references, errors);
        }
      },
    })
    .on('style', {
      text(chunk) {
        style += chunk.text;

        if (chunk.lastInTextNode) {
          collectStyles(from, style, references);

          style = '';
        }
      },
    })
    .on('[style]', {
      element(element) {
        collectStyles(from, element.getAttribute('style') ?? '', references);
      },
    })
    .transform(html);
}

function collectImports(
  from: string,
  script: string,
  references: Reference[],
  errors: string[],
): void {
  try {
    const imports = new Bun.Transpiler({ loader: 'js' }).scanImports(script);

    for (const entry of imports) {
      if (entry.kind === 'import-statement') {
        references.push({ from, path: entry.path, isImport: true });
      }
    }
  } catch {
    errors.push(`${from}: cannot parse script imports`);
  }
}

function collectStyles(from: string, style: string, references: Reference[]): void {
  const urls = style.matchAll(
    /(?:url\(\s*|@import\s+(?=["']))(?:"(?<double>[^"]+)"|'(?<single>[^']+)'|(?<bare>[^\s)]+))/giu,
  );

  for (const match of urls) {
    const groups = match.groups;

    references.push({
      from,
      path: groups?.['double'] ?? groups?.['single'] ?? groups?.['bare'] ?? '',
      isImport: false,
    });
  }
}

const root = 'https://widget.invalid/files/';

function isDeclared(
  reference: Reference,
  paths: ReadonlySet<string>,
  packages: readonly string[],
  packageFiles: PackageFiles | undefined,
): boolean {
  const path = reference.path;

  if (!reference.isImport && (path.startsWith('data:') || path.startsWith('#'))) {
    return true;
  }

  try {
    if (path.startsWith(devicePagePaths.packages)) {
      const requested = decodeURIComponent(new URL(path, root).pathname);

      return packages.some((spec) => {
        const prefix = `${devicePagePaths.packages}${spec}/`;

        return (
          requested.startsWith(prefix) &&
          (packageFiles === undefined ||
            packageFiles.get(spec)?.includes(requested.slice(prefix.length)) === true)
        );
      });
    }

    if (
      path.startsWith('/') ||
      URL.canParse(path) ||
      (reference.isImport && !path.startsWith('./') && !path.startsWith('../'))
    ) {
      return false;
    }

    const base =
      root +
      reference.from
        .split('/')
        .map((segment) => encodeURIComponent(segment))
        .join('/');

    const url = new URL(path, base);

    return (
      url.href.startsWith(root) &&
      paths.has(decodeURIComponent(url.pathname.slice('/files/'.length)))
    );
  } catch {
    return false;
  }
}
