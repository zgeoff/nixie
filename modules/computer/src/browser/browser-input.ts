import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { AWAKE_AFTER_USE_MS } from '../constants.ts';

// The fields that several of the browser's operations take.
export const browserInput = {
  tabID: z.string().min(1).describe('The ID of an open tab, as a view gives it, such as t2.'),
  viewID: field
    .id('computer.view')
    .describe('The view that you decided on. Any other page or a changed control refuses the act.'),
  control: z
    .string()
    .min(1)
    .describe('The name of a control in the view, as its words mark it, such as E4.'),
  url: z
    .string()
    .min(1)
    .describe(
      'The whole http or https address, such as https://tide.example/orders. Leave it out when you pass linkID.',
    )
    .exactOptional(),
  linkID: z
    .string()
    .min(1)
    .describe(
      'The ID of a link shown in this conversation, such as L12. Leave it out when you pass url.',
    )
    .exactOptional(),
};

export const BLOCKED_NOTE =
  " When the site's bot protection answers in place of the page, blocked says why, and trying again won't get past it.";

export const SLEEP_NOTE = ` The computer sleeps after ${String(AWAKE_AFTER_USE_MS / 60_000)} minutes without use, which closes every tab and keeps the sign-ins, so open the page again then.`;
export const PAGE_NOTE = ` The words come in parts, and computer_browser_read gives another. A mark such as [E4 textbox "Name"] is a control: pass E4 and the viewID to click or fill it.${BLOCKED_NOTE}${SLEEP_NOTE}`;
