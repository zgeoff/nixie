import type { PushNoticePayload } from '@heynixie/contract';
import type { PushNotice } from '../types';
import { renderNoticeText } from './render-notice-text';

// What the push service carries to the browser: the text, the link and whether the notice alerts.
export function buildNoticePayload(notice: PushNotice): PushNoticePayload {
  return { text: renderNoticeText(notice), link: notice.link, isLoud: notice.level === 'loud' };
}
