import type { PushNoticePayload } from '@heynixie/contract';
import type { PushNotice } from '../types';
import { renderNoticeText } from './render-notice-text';

export function buildNoticePayload(notice: PushNotice): PushNoticePayload {
  return { text: renderNoticeText(notice), link: notice.link, isLoud: notice.level === 'loud' };
}
