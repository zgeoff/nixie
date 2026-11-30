import type { ToolOutcome } from '@heynixie/tools/definition';
import type { FetchReply } from '@heynixie/wire/fetch';
import type { PageFetch } from '../page/page-fetch';
import { pickPageView } from '../page/pick-page-view';
import type { PassOutcome } from '../page/read-fetch-pass';
import type { PageView } from '../utils/parse-web-fetch-request';
import { writeWebFetchPage } from '../web/write-web-fetch-page';
import { fitFetchedImage } from './fit-fetched-image';

export function writeFetchOutcome(
  fetching: PageFetch,
  outcome: PassOutcome,
  view: PageView,
): Promise<ToolOutcome> {
  if (outcome.kind === 'ended') {
    return Promise.resolve({ status: 'error', message: outcome.reason });
  }

  if (outcome.kind === 'paused') {
    return Promise.resolve({
      status: 'error',
      message: `${outcome.host} asked for a pause, so fetch it again in ${Math.ceil(outcome.leftMs / 1000)} seconds`,
    });
  }

  if (outcome.kind === 'cached') {
    return Promise.resolve(pickPageView(outcome.page, view, true));
  }

  return outcome.reply.kind === 'image'
    ? runImageResult(fetching, outcome.reply)
    : runPageResult(fetching, outcome.reply, outcome.sentURL, view);
}

type ImageReply = Extract<FetchReply, { readonly kind: 'image' }>;

async function runImageResult(fetching: PageFetch, reply: ImageReply): Promise<ToolOutcome> {
  const fitted = await fitFetchedImage(Buffer.from(reply.base64, 'base64'), fetching.imageLongEdge);

  if (fitted.kind === 'unreadable') {
    return {
      status: 'error',
      message: `${reply.url} sent ${reply.contentType ?? 'a body'} that is no image the model can see: ${fitted.reason}`,
    };
  }

  if (fetching.reserveImages === null) {
    return {
      status: 'error',
      message: `${reply.url} is an image, and this call cannot show the model an image`,
    };
  }

  if (!fetching.reserveImages([fitted.image])) {
    return {
      status: 'error',
      message: `${reply.url} is an image, and this session holds as many images as it can take`,
    };
  }

  return {
    status: 'ok',
    result: {
      url: reply.url,
      status: reply.status,
      contentType: reply.contentType,
      page: null,
      part: null,
      parts: 0,
      text: null,
      isTruncated: false,
      blocked: null,
      isCached: false,
      image: { mediaType: fitted.image.mediaType, width: fitted.width, height: fitted.height },
    },
    images: [fitted.image],
  };
}

type PageReply = Extract<FetchReply, { readonly kind: 'page' }>;

async function runPageResult(
  fetching: PageFetch,
  reply: PageReply,
  sentURL: string,
  view: PageView,
): Promise<ToolOutcome> {
  if (reply.text === null) {
    return {
      status: 'ok',
      result: {
        url: reply.url,
        status: reply.status,
        contentType: reply.contentType,
        page: null,
        part: null,
        parts: 0,
        text: null,
        isTruncated: reply.isTruncated,
        blocked: reply.blocked,
        isCached: false,
      },
    };
  }

  const stored = await writeWebFetchPage(
    fetching.log,
    { ...reply, fetchURL: sentURL, text: reply.text },
    fetching.session,
    fetching.limits,
  );

  return stored === null
    ? {
        status: 'error',
        message: 'the session ended while the page was fetched, so fetch it again by its url',
      }
    : pickPageView(stored, view, false);
}
