let mockWallet: string | null = '0xa';
let mockIdentity: () => void = () => {};
const mockCall = jest.fn();
jest.mock('@/lib/private-api', () => ({
  callPrivate: (...a: unknown[]) => mockCall(...a),
  privateWallet: () => mockWallet,
  onPrivateIdentity: (fn: () => void) => { mockIdentity = fn; return () => {}; },
}));
let mockAppState: (s: string) => void = () => {};
jest.mock('react-native', () => ({
  Platform: { OS: 'ios', select: (o: any) => o.ios ?? o.default },
  NativeModules: {},
  AppState: { currentState: 'active', addEventListener: (_: string, fn: any) => { mockAppState = fn; return { remove: () => {} }; } },
}));
const mockOpened: { topic: string; on: Record<string, (m: any) => void>; status: (s: string) => void }[] = [];
const mockRemoved = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: {
    channel: (topic: string) => {
      const entry = { topic, on: {} as any, status: (_: string) => {} };
      mockOpened.push(entry);
      const ch: any = {
        on: (_: string, f: { event: string }, fn: any) => { entry.on[f.event] = fn; return ch; },
        subscribe: (fn: any) => { entry.status = fn; return ch; },
      };
      return ch;
    },
    removeChannel: (...a: unknown[]) => mockRemoved(...a),
  },
}));

import { subscribePrivateChanges, type PrivateChange } from '@/lib/private-live';

const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
let stops: (() => void)[] = [];
let seen: PrivateChange[] = [];
const listen = () => stops.push(subscribePrivateChanges((c) => seen.push(c)));

beforeEach(() => {
  jest.useFakeTimers();
  mockWallet = '0xa'; mockOpened.length = 0; seen = []; stops = [];
  mockRemoved.mockClear();
  mockCall.mockReset().mockResolvedValue({ topic: 'me:1' });
});
afterEach(() => { stops.forEach((s) => s()); jest.useRealTimers(); });

it('shares one channel and passes the signals on', async () => {
  listen(); listen();
  await settle();
  expect(mockOpened.map((o) => o.topic)).toEqual(['me:1']);
  mockOpened[0].on.message({ payload: { conversation_id: 'c' } });
  expect(seen).toEqual([{ type: 'message', conversationId: 'c' }, { type: 'message', conversationId: 'c' }]);
  stops[0](); expect(mockRemoved).not.toHaveBeenCalled();
  stops[1](); expect(mockRemoved).toHaveBeenCalledTimes(1);
});

it('checks every 30 seconds only while there is no live channel', async () => {
  mockCall.mockResolvedValue({ topic: null });
  listen(); await settle();
  jest.advanceTimersByTime(30_000); await settle();
  expect(seen).toEqual([{ type: 'check' }]);
  mockCall.mockResolvedValue({ topic: 'me:1' });
  jest.advanceTimersByTime(30_000); await settle();
  mockOpened[0].status('SUBSCRIBED');
  seen = [];
  jest.advanceTimersByTime(90_000);
  expect(seen).toEqual([]);
  mockAppState('active');
  expect(seen).toEqual([{ type: 'check' }]);
});

it('drops the channel when another person signs in', async () => {
  listen(); await settle();
  mockWallet = '0xb'; mockCall.mockResolvedValue({ topic: 'me:2' });
  mockIdentity(); await settle();
  expect(mockRemoved).toHaveBeenCalledTimes(1);
  expect(mockOpened.map((o) => o.topic)).toEqual(['me:1', 'me:2']);
});
