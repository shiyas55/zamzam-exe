export const SORT_ORDER_LOCK_KEY = 'zamzam_sort_order_locked';

const STOP_TAG_MATCH_REGEX = /\[(?:Stop|Order)\s*#?\s*(\d+)\]/i;
const STOP_TAG_STRIP_REGEX = /\[(?:Stop|Order)\s*#?\s*\d+\]/gi;

/** Return true unless the user explicitly unlocked sort-order editing. */
export function isSortOrderLocked(): boolean {
  try {
    return localStorage.getItem(SORT_ORDER_LOCK_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setSortOrderLocked(locked: boolean): void {
  try {
    localStorage.setItem(SORT_ORDER_LOCK_KEY, locked ? 'true' : 'false');
  } catch {
    // ignore storage failures
  }
}

export function parseCustomerStopNote(notes: string | undefined | null): number | undefined {
  if (!notes) return undefined;
  const match = notes.match(STOP_TAG_MATCH_REGEX);
  if (!match || !match[1]) return undefined;
  const parsed = parseInt(match[1], 10);
  return !isNaN(parsed) && parsed > 0 ? parsed : undefined;
}

export function updateCustomerStopNote(currentNotes: string | undefined | null, newStop: number | null): string {
  const notesStr = (currentNotes || '').trim();
  const cleanNotes = notesStr.replace(STOP_TAG_STRIP_REGEX, '').replace(/\s{2,}/g, ' ').trim();
  if (newStop === null || newStop === undefined || isNaN(newStop) || newStop <= 0) {
    return cleanNotes;
  }
  const tag = `[Stop #${newStop}]`;
  return cleanNotes ? `${tag} ${cleanNotes}` : tag;
}

/**
 * Only auto-assign max+1 when every existing shop already has a stop number;
 * otherwise leave blank so new shops sort at the end instead of jumping ahead of unnumbered shops.
 */
export function getDefaultNewShopStopOrder(existingStops: Array<number | undefined | null>): string {
  if (existingStops.length === 0) return '';
  let maxStop = 0;
  for (const stop of existingStops) {
    if (typeof stop !== 'number' || isNaN(stop) || stop <= 0) {
      return '';
    }
    if (stop > maxStop) maxStop = stop;
  }
  return maxStop > 0 ? String(maxStop + 1) : '';
}
