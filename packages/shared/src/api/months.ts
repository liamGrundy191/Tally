// Closing a month (6.1): the request body, shared by the API and the web app.
import { z } from 'zod';
import { rowKey } from '../rules/names.ts';

/** The month's name as typed in the Close window ("November 2026"), checked again by the server. */
export const closeMonthSchema = z.object({ name: z.string().max(50) });

/** Fixed Excel headings a box's heading may not take (D79): it would read as one of them. */
export const FIXED_HEADINGS = [
  'מקום עבודה',
  'רגיל',
  'עובד',
  'סה"כ',
  'סה"כ שעות',
  'שמות',
  'לא נכללו',
];
export const MAX_BOXES = 10;
/** A ticket box as typed on the Settings page (D79): its label and its Excel heading. */
export const boxSchema = z.object({
  name: z.string().trim().min(1, 'Type the box name.').max(30, 'At most 30 characters.'),
  heading: z
    .string()
    .trim()
    .min(1, 'Type the Excel column heading.')
    .max(20, 'At most 20 characters.')
    .refine(
      (h) => !FIXED_HEADINGS.some((f) => rowKey(f) === rowKey(h)),
      'The Excel already has a column of that name.',
    ),
});
