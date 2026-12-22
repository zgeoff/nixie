import type { BodyFields, BodyFieldsRequest } from '@heynixie/policy/action';

export function buildBrowserBodyFields(request: BodyFieldsRequest): BodyFields {
  if (request.tool !== 'computer.browser_click' && request.tool !== 'computer.browser_fill') {
    return { status: 'none' };
  }

  const tab = request.input['tab'];
  const element = request.input['element'];
  const value = request.input['value'];

  if (typeof tab !== 'string' || typeof element !== 'string') {
    return { status: 'unreadable' };
  }

  return {
    status: 'fields',
    fields: {
      ...(typeof value === 'string' ? { Text: value } : {}),
      Target: `Control ${element} in tab ${tab}`,
    },
    hiddenFields: ['tab', 'element', 'submit', 'value'],
    sentence: buildBrowserSentence(request),
    approveLabel: 'Allow once',
  };
}

function buildBrowserSentence(request: BodyFieldsRequest): string {
  const [origin, target] = request.destinations ?? [];
  const site = origin === undefined ? '' : ` on ${origin}`;

  if (request.tool === 'computer.browser_fill') {
    return request.input['submit'] === true
      ? `Fill in a field and submit the form${site}.`
      : `Fill in a field${site}.`;
  }

  if (request.effects?.includes('fetch') === true && !request.effects.includes('send')) {
    if (origin === undefined) {
      return 'Follow a link.';
    }

    return target === undefined
      ? `Follow a link to ${origin}.`
      : `Follow a link from ${origin} to ${target}.`;
  }

  return target === undefined
    ? `Click a control that may send information to ${origin ?? 'the site'}.`
    : `Click a control${site}. This may send information to ${target}.`;
}
