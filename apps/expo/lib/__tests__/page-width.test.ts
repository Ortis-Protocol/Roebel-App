import {
  BROWSE_MAX_WIDTH,
  CHAT_MAX_WIDTH,
  READING_MAX_WIDTH,
  gridColumns,
  gridItemWidth,
  pageMaxWidth,
  sheetWidthFor,
  tabPageMaxWidth,
} from '../layout/page-width';

describe('page width', () => {
  it('reads detail pages in one column', () => {
    expect(pageMaxWidth('event/[id]')).toBe(READING_MAX_WIDTH);
    expect(pageMaxWidth('settings')).toBe(READING_MAX_WIDTH);
    expect(pageMaxWidth('news/[slug]')).toBe(READING_MAX_WIDTH);
  });

  it('leaves maps, video, games and the tab shell the whole window', () => {
    for (const r of ['(tabs)', 'location', 'live/[slug]', 'games/speedrun', 'mini-app/[slug]', 'audio/player']) {
      expect(pageMaxWidth(r)).toBeNull();
    }
  });

  it('never narrows a transparent modal (its scrim covers the window)', () => {
    expect(pageMaxWidth('anything', 'transparentModal')).toBeNull();
  });

  it('gives grids and chats their own widths', () => {
    expect(pageMaxWidth('marketplace/index')).toBe(BROWSE_MAX_WIDTH);
    expect(pageMaxWidth('marketplace/[id]')).toBe(READING_MAX_WIDTH);
    expect(pageMaxWidth('kitchen/tables')).toBe(BROWSE_MAX_WIDTH);
    expect(pageMaxWidth('messages/[conversationId]')).toBe(CHAT_MAX_WIDTH);
    expect(pageMaxWidth('event/[id]/chat')).toBe(CHAT_MAX_WIDTH);
    expect(pageMaxWidth('chat')).toBe(CHAT_MAX_WIDTH);
  });

  it('sizes the main sections', () => {
    expect(tabPageMaxWidth('index')).toBe(READING_MAX_WIDTH);
    expect(tabPageMaxWidth('explore')).toBe(BROWSE_MAX_WIDTH);
    expect(tabPageMaxWidth('chat-tab')).toBeNull();
  });

  it('caps sheets', () => {
    expect(sheetWidthFor(412)).toBe(412);
    expect(sheetWidthFor(900)).toBe(560);
  });
});

describe('grid columns', () => {
  it('keeps two columns on every phone', () => {
    for (const w of [320, 360, 393, 412, 430]) expect(gridColumns(w)).toBe(2);
  });

  it('adds columns as the content widens', () => {
    expect(gridColumns(640)).toBe(3);
    expect(gridColumns(960)).toBe(5);
    expect(gridColumns(2000)).toBe(6);
  });

  it('fills the row exactly', () => {
    const w = 640;
    const n = gridColumns(w);
    expect(gridItemWidth(w, n) * n + 12 * (n - 1)).toBeLessThanOrEqual(w - 32);
    expect(gridItemWidth(412, 2)).toBe(184);
  });
});
