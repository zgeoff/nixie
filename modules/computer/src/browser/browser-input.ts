import { field } from '@heynixie/kernel';
import { z } from 'zod';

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
    .describe('The whole http or https address, such as https://tide.example/orders.'),
};

export const PAGE_NOTE =
  ' The words come in parts, and computer_browser_read gives another. A mark such as [E4 textbox "Name"] is a control: pass E4 and the viewID to click or fill it.';

export const SLEEP_NOTE =
  ' The computer sleeps after 30 minutes without use, which closes every tab and keeps the sign-ins.';
