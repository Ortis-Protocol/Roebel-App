/**
 * How wide a page gets on a wide window (an unfolded Fold, a tablet). Phones are not affected:
 * every cap is wider than a compact window. Pure, so the route table is unit-tested.
 *
 *   reading   one centred column: detail pages, forms, settings, the feed, a chat
 *   browse    a wider column for pages that lay their items out in a grid (gridColumns)
 *   full      the whole window: maps, video, camera, games, mini apps, modals over the page
 */
export const READING_MAX_WIDTH = 640;
export const CHAT_MAX_WIDTH = 760;
export const BROWSE_MAX_WIDTH = 960;
/** Bottom sheets and trays stay a phone-sized card, centred. */
export const SHEET_MAX_WIDTH = 560;
/** List pane of a list + detail layout (Chat), and the place panel beside the map. */
export const LIST_PANE_WIDTH = 360;
export const SIDE_PANEL_WIDTH = 400;

/** Root-stack routes (first path segment, or the full name) that use the whole window. */
const FULL_WIDTH = new Set([
  '(tabs)', // lays out its own sections (tabPageMaxWidth)
  'location',
  'live',
  'games',
  'mini-app',
  'poi',
  'tour',
  'tours',
  'transit',
  'wildlife',
  'welcome',
  'consent',
  'app-update',
  'audio',
  'create', // an invisible hop that opens the composer sheet
  'design-system',
  'chat-kit',
  'dev',
  'stamp-scan',
  'verification',
  '+not-found',
]);

const BROWSE = new Set(['marketplace/index', 'menu/[categoryId]', 'kitchen', 'order']);
const CHAT = new Set(['chat', 'messages', 'event/[id]/chat']);

function lookup(set: Set<string>, routeName: string): boolean {
  return set.has(routeName) || set.has(routeName.split('/')[0]);
}

/** Max width of a root-stack page, or null for the whole window. */
export function pageMaxWidth(routeName: string, presentation?: string): number | null {
  if (presentation?.toLowerCase().includes('transparent')) return null;
  if (BROWSE.has(routeName) || BROWSE.has(routeName.split('/')[0])) return BROWSE_MAX_WIDTH;
  if (CHAT.has(routeName) || (CHAT.has(routeName.split('/')[0]) && routeName !== 'chat/computer/[threadId]')) {
    return CHAT_MAX_WIDTH;
  }
  if (lookup(FULL_WIDTH, routeName)) return null;
  return READING_MAX_WIDTH;
}

/** Max width of a main section inside the tab shell (file names of app/(tabs)). */
export function tabPageMaxWidth(routeName: string): number | null {
  switch (routeName) {
    case 'index': // Austausch
    case 'profile':
      return READING_MAX_WIDTH;
    case 'search': // the assistant chat
    case 'dashboard':
      return CHAT_MAX_WIDTH;
    case 'explore':
      return BROWSE_MAX_WIDTH;
    default: // chat-tab: list + conversation panes
      return null;
  }
}

/** Width of a bottom sheet in a window. */
export function sheetWidthFor(windowWidth: number): number {
  return Math.min(windowWidth, SHEET_MAX_WIDTH);
}

/**
 * Columns of a card grid: as many as fit at `minItemWidth`, at least `min`.
 * 2 on every phone (360–430 dp), 3 in a reading column, 4–5 in a browse column.
 */
export function gridColumns(
  contentWidth: number,
  { minItemWidth = 168, gap = 12, padding = 16, min = 2, max = 6 }: {
    minItemWidth?: number;
    gap?: number;
    padding?: number;
    min?: number;
    max?: number;
  } = {},
): number {
  const fit = Math.floor((contentWidth - padding * 2 + gap) / (minItemWidth + gap));
  return Math.max(min, Math.min(max, fit));
}

/** Width of one grid item for `columns` columns. */
export function gridItemWidth(contentWidth: number, columns: number, gap = 12, padding = 16): number {
  return Math.floor((contentWidth - padding * 2 - gap * (columns - 1)) / columns);
}
