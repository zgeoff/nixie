import { fitPicture } from '@heynixie/files';
import { pickBodyKind } from '@heynixie/page-text';
import type { PageText } from '@heynixie/page-text';
import { READ_LIMIT_MS, TEXT_BYTES_PER_BODY_BYTE } from '../constants.ts';
import { startTimeLimit } from '../utils/start-time-limit.ts';
import { pickPictureName } from './pick-picture-name.ts';
import type { FetchContext, FetchDeps, FetchEnd, SiteReply } from './types.ts';

// Reads what a site sent: a page in a sandbox that is used once, and a picture into a file. The secrets
// that nixie knows go before anything is cut into parts, so no part ends inside one.
export async function readPageReply(
  deps: FetchDeps,
  sentURL: string,
  reply: SiteReply,
  context: FetchContext,
): Promise<FetchEnd> {
  const url = deps.scrubText(reply.url);
  const kind = pickBodyKind(reply.contentType);

  if (reply.status >= 500) {
    const why = reply.blocked === null ? '' : `, ${reply.blocked}`;

    return { kind: 'failed', reason: `${url} answered ${String(reply.status)}${why}` };
  }

  const head = {
    url,
    status: reply.status,
    contentType: reply.contentType,
    isTruncated: reply.isTruncated,
    blocked: reply.blocked,
  };

  if (kind === 'binary' || kind === 'picture') {
    if (!reply.hasBody || reply.blocked !== null || reply.isTruncated) {
      return { kind: 'bare', ...head };
    }

    return kind === 'picture'
      ? stagePicture(deps, reply, head, context)
      : stageFile(deps, reply, head, context);
  }

  const read = await tryReadText(deps, reply, context);

  if (read === null) {
    return { kind: 'failed', reason: `nixie could not read what ${url} sent in its sandbox` };
  }

  return {
    kind: 'page',
    page: {
      ...head,
      finalURL: reply.url,
      sentURL,
      isTruncated: reply.isTruncated || read.isCut,
      text: deps.scrubText(read.text),
      links: read.links.map((link) => deps.scrubText(link)),
    },
  };
}

type Head = Omit<Extract<FetchEnd, { kind: 'bare' }>, 'kind'>;

async function stagePicture(
  deps: FetchDeps,
  reply: SiteReply,
  head: Head,
  context: FetchContext,
): Promise<FetchEnd> {
  const fitted = await fitPicture(reply.bytes, {
    longEdge: deps.settings.pictureLongEdge,
    maxBytes: deps.settings.pictureBytes,
  });

  if (fitted.kind !== 'picture') {
    return { kind: 'failed', reason: `${head.url} sent a picture that nixie can't show` };
  }

  const staged = await deps.files.stage(
    {
      name: pickPictureName(head.url, fitted.mediaType),
      mediaType: fitted.mediaType,
      bytes: fitted.bytes,
    },
    context,
  );

  return { kind: 'picture', ...head, staged, width: fitted.width, height: fitted.height };
}

async function stageFile(
  deps: FetchDeps,
  reply: SiteReply,
  head: Head,
  context: FetchContext,
): Promise<FetchEnd> {
  const name = URL.parse(head.url)?.pathname.split('/').at(-1) ?? '';

  const staged = await deps.files.stage(
    {
      name: name === '' ? 'download' : name,
      mediaType: reply.contentType ?? 'application/octet-stream',
      bytes: reply.bytes,
    },
    context,
  );

  return { kind: 'file', ...head, staged };
}

// Null when the sandbox or its program fails, or takes too long.
async function tryReadText(
  deps: FetchDeps,
  reply: SiteReply,
  context: FetchContext,
): Promise<PageText | null> {
  if (deps.reader === null || deps.readers === null) {
    return null;
  }

  using limit = startTimeLimit(deps.clock, READ_LIMIT_MS, context.signal);

  try {
    await using sandbox = await deps.readers.open({ signal: limit.signal });

    return await deps.reader.readText(
      sandbox,
      { bytes: reply.bytes, contentType: reply.contentType ?? '', url: reply.url },
      deps.settings.pageBytes * TEXT_BYTES_PER_BODY_BYTE,
      limit.signal,
    );
  } catch (error) {
    if (context.signal.aborted) {
      throw error;
    }

    return null;
  }
}
