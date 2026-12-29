/** Suche: first message → thread in place, login in between, failure, account switch. */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

const mockState: { wallet: string | null; pendingLogin: (() => void) | null; create: jest.Mock } = {
  wallet: '0xA',
  pendingLogin: null,
  create: jest.fn(),
};
const mockSnackbar = jest.fn();
// Function declaration: the jest.mock factories below run before any const is set.
function mockHost(name: string) {
  return (props: Record<string, unknown>) => {
    const R = jest.requireActual('react');
    return R.createElement(name, props, props.children as never);
  };
}

jest.mock('expo-router', () => ({ useFocusEffect: () => {}, useRouter: () => ({ push: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@expo/vector-icons', () => ({ Feather: () => null }));
jest.mock('@/components/BottomNavigation', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/GlassSurface', () => ({ GlassProvider: mockHost('glass'), GlassBackdrop: mockHost('backdrop') }));
jest.mock('@/components/assistant/AssistantHome', () => ({ AssistantHome: mockHost('home') }));
jest.mock('@/components/assistant/ThreadHistorySheet', () => ({ ThreadHistorySheet: mockHost('history') }));
jest.mock('@/components/chat', () => ({ GlassCircleButton: mockHost('button'), useChatTokens: () => ({}) }));
jest.mock('@/components/chat/ChatSheetsProvider', () => ({ ChatSheetsProvider: mockHost('sheets') }));
jest.mock('@/components/chat/ThreadView', () => ({ ThreadView: mockHost('thread') }));
jest.mock('@/context/AuthGateContext', () => ({
  useRequireAuth: () => (cb: () => void) => {
    mockState.pendingLogin = cb;
  },
}));
jest.mock('@/context/ChatContext', () => ({
  ChatProvider: mockHost('provider'),
  useChatAccount: () => (mockState.wallet ? { address: mockState.wallet } : null),
  useChatActions: () => ({ createAssistantThread: mockState.create }),
  useChatBootstrap: () => ({ isConnected: !!mockState.wallet, hasSession: true, threads: [], startSession: jest.fn() }),
}));
jest.mock('@/context/SnackbarContext', () => ({ useSnackbar: () => ({ showSnackbar: mockSnackbar }) }));
jest.mock('@/hooks/useKeyboardHeight', () => ({ useKeyboardHeight: () => 0 }));
jest.mock('@/lib/nav-bar-style', () => ({ useNavBarStyle: () => 'glass' }));
jest.mock('@/lib/navigation/useShellGuard', () => ({ useShellGuard: () => true }));
jest.mock('@/lib/chat/api', () => ({ ChatApiError: class ChatApiError extends Error {} }));

import SearchTab from '@/components/sections/SearchSection';

const question = { text: 'Was ist los?', images: [] };
let r: TestRenderer.ReactTestRenderer;
const find = (name: string) => r.root.findAll((n) => (n.type as unknown) === name)[0];
const ask = async () => {
  let taken: unknown;
  await act(async () => {
    taken = find('home').props.onAsk(question);
  });
  return taken;
};

beforeEach(async () => {
  mockState.wallet = '0xA';
  mockState.pendingLogin = null;
  mockState.create = jest.fn(async () => ({ id: 't1' }));
  mockSnackbar.mockClear();
});
afterEach(() => act(() => r.unmount()));
const mount = () => act(async () => void (r = TestRenderer.create(<SearchTab />)));

it('opens a thread in place and hands over the question', async () => {
  await mount();
  expect(await ask()).toBe(true);
  expect(find('thread').props).toMatchObject({
    threadId: 't1',
    surface: 'search',
    starter: { text: 'Was ist los?', autoSend: true },
  });
  act(() => find('thread').props.onStarterConsumed());
  expect(find('thread').props.starter).toBeNull();
});

it('keeps the text while signed out and asks after the login', async () => {
  mockState.wallet = null;
  await mount();
  expect(await ask()).toBe(false);
  expect(mockState.create).not.toHaveBeenCalled();
  mockState.wallet = '0xB';
  await act(async () => {
    mockState.pendingLogin?.();
    r.update(<SearchTab />);
  });
  expect(mockState.create).toHaveBeenCalledTimes(1);
  expect(find('thread').props.starter.text).toBe('Was ist los?');
});

it('puts the text back when the thread cannot be opened', async () => {
  mockState.create = jest.fn(async () => {
    throw new Error('offline');
  });
  await mount();
  await ask();
  expect(find('home').props.draft).toBe('Was ist los?');
  expect(find('home').props.starting).toBeNull();
  expect(mockSnackbar).toHaveBeenCalled();
});

it('closes the open chat when the account changes', async () => {
  await mount();
  await ask();
  expect(find('thread')).toBeTruthy();
  mockState.wallet = '0xB';
  await act(async () => r.update(<SearchTab />));
  expect(find('thread')).toBeUndefined();
  expect(find('home')).toBeTruthy();
});
