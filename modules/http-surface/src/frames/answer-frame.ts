import { toErrorFields } from '@heynixie/logger';
import type { FrameAnswer, HTTPTransportOptions } from '../types.ts';
import { buildFramePolicy } from './build-frame-policy.ts';

export const PAGES_PATH = '/rpc/pages/';

const HEADERS = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
} as const;

// What stands for anything but an HTML page: it loads nothing, runs nothing and draws no frame.
const CLOSED_POLICY = "default-src 'none'; sandbox";

// Serves a feature's page to a frame, which has no session and can send no header of nixie's. The
// feature finds its permission in the path.
export async function answerFrame(
  ports: Pick<HTTPTransportOptions, 'framePages' | 'log' | 'origin'>,
  request: Request,
): Promise<Response> {
  if (request.method !== 'GET') {
    return answerText('only GET reads a page', 405, { allow: 'GET' });
  }

  const url = new URL(request.url);

  const [name = '', ...rest] = url.pathname.slice(PAGES_PATH.length).split('/');
  const page = ports.framePages.find((one) => one.name === name);

  if (page === undefined) {
    return answerText('not found', 404);
  }

  try {
    const answer = await page.answer(rest.join('/'), { origin: ports.origin ?? url.origin });

    if (answer === null) {
      return answerText('not found', 404);
    }

    return answer.mediaType.split(';')[0]?.trim().toLowerCase() === 'text/html'
      ? answerPage(ports, name, answer)
      : new Response(answer.body, {
          headers: {
            ...HEADERS,
            'content-type': answer.mediaType,
            'content-security-policy': CLOSED_POLICY,

            // The frame's own origin is opaque, so its scripts and fonts load as from another site.
            'access-control-allow-origin': '*',
          },
        });
  } catch (error) {
    ports.log('web.page_failed', { page: name, ...toErrorFields(error) }, 'error');

    return answerText('the page failed', 500);
  }
}

function answerText(text: string, status: number, headers: Record<string, string> = {}): Response {
  return new Response(text, {
    status,
    headers: { ...HEADERS, 'content-security-policy': CLOSED_POLICY, ...headers },
  });
}

function answerPage(
  ports: Pick<HTTPTransportOptions, 'log'>,
  name: string,
  answer: FrameAnswer,
): Response {
  const built = buildFramePolicy(answer.policy);

  if (built.kind === 'refused') {
    ports.log('web.page_policy_refused', { page: name, directive: built.directive }, 'error');

    return answerText('the page failed', 500);
  }

  // A browser guesses the encoding of a page that names none.
  const mediaType = answer.mediaType.includes('charset=')
    ? answer.mediaType
    : 'text/html; charset=utf-8';

  return new Response(answer.body, {
    headers: {
      ...HEADERS,
      'content-type': mediaType,
      'content-security-policy': built.policy,
    },
  });
}
