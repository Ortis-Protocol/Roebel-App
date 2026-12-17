import { tabDots } from '../navigation/tab-dots';
import type { MainTab } from '../navigation/goToTab';

const citizen: MainTab[] = ['home', 'search', 'explore', 'chat', 'profile'];
const org: MainTab[] = ['home', 'dashboard', 'chat', 'profile'];
const none = { exploreNew: false, unreadMessages: 0, unreadAssistant: false };

describe('tabDots', () => {
  it('shows nothing when nothing is new', () => {
    expect(tabDots({ tabs: citizen, activeTab: 'home', ...none })).toEqual({});
  });
  it('marks Suche for assistant answers and Chat for messages', () => {
    expect(tabDots({ tabs: citizen, activeTab: 'home', ...none, unreadAssistant: true })).toEqual({ search: 'alert' });
    expect(tabDots({ tabs: citizen, activeTab: 'home', ...none, unreadMessages: 2 })).toEqual({ chat: 'alert' });
  });
  it('has no unread dot on the section that is open', () => {
    const all = { exploreNew: true, unreadMessages: 1, unreadAssistant: true };
    expect(tabDots({ tabs: citizen, activeTab: 'search', ...all })).toEqual({ explore: 'brand', chat: 'alert' });
    expect(tabDots({ tabs: citizen, activeTab: 'chat', ...all })).toEqual({ explore: 'brand', search: 'alert' });
  });
  it('counts assistant answers on Chat in the org shell', () => {
    expect(tabDots({ tabs: org, activeTab: 'home', ...none, unreadAssistant: true })).toEqual({ chat: 'alert' });
  });
});
