const mockSession = {
  getStoredChatSession: jest.fn(),
  ensureChatSession: jest.fn(),
  clearChatSession: jest.fn(),
};
jest.mock('@/lib/chat/session', () => mockSession);
jest.mock('@/lib/signed-request', () => ({ getApiBaseUrl: () => 'https://api.test' }));
jest.mock('@/lib/passkey/api-session-runtime', () => ({ canSignSilently: jest.fn(async () => true) }));

const A = '0x' + 'a'.repeat(40);
const B = '0x' + 'B'.repeat(40);
const account = (address: string) => ({ address, signMessage: jest.fn() });
const ok = (data: unknown) => ({ status: 200, json: async () => ({ ok: true, data }) });
const denied = { status: 401, json: async () => ({ ok: false, code: 'SESSION_INVALID', message: 'x' }) };

let api: typeof import('@/lib/private-api');
const fetchMock = jest.fn();

beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
  fetchMock.mockReset();
  (global as any).fetch = fetchMock;
  mockSession.getStoredChatSession.mockResolvedValue(null);
  mockSession.ensureChatSession.mockResolvedValue('fresh');
  api = require('@/lib/private-api');
});

const auth = (n: number) => fetchMock.mock.calls[n][1].headers.Authorization;

it('uses the stored session of the cached wallet before the wallet has reconnected', async () => {
  mockSession.getStoredChatSession.mockResolvedValue({ token: 'stored' });
  fetchMock.mockResolvedValue(ok({ count: 2 }));
  api.bindPrivateIdentity({ wallet: A });
  expect(await api.callPrivate('notifications_unread')).toEqual({ count: 2 });
  expect(auth(0)).toBe('Bearer stored');
  expect(mockSession.ensureChatSession).not.toHaveBeenCalled();
});

it('waits for the login, then signs in without a prompt', async () => {
  fetchMock.mockResolvedValue(ok(null));
  const call = api.callPrivate('inbox', { account_id: 'x', action: 'other' });
  api.bindPrivateIdentity({ account: account(B) });
  await call;
  expect(mockSession.ensureChatSession).toHaveBeenCalledWith(expect.anything(), { force: false, background: true });
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).action).toBe('inbox');
});

it('only an interactive call may prompt', async () => {
  fetchMock.mockResolvedValue(ok(null));
  api.bindPrivateIdentity({ account: account(A) });
  await api.callPrivate('messages', {}, { interactive: true });
  expect(mockSession.ensureChatSession).toHaveBeenCalledWith(expect.anything(), { force: false, background: false });
});

it('renews a refused session once', async () => {
  mockSession.getStoredChatSession.mockResolvedValue({ token: 'old' });
  fetchMock.mockResolvedValueOnce(denied).mockResolvedValueOnce(ok(1));
  api.bindPrivateIdentity({ account: account(A) });
  expect(await api.callPrivate('unread')).toBe(1);
  expect([auth(0), auth(1)]).toEqual(['Bearer old', 'Bearer fresh']);
  fetchMock.mockResolvedValue(denied);
  await expect(api.callPrivate('unread')).rejects.toMatchObject({ code: 'SESSION_INVALID' });
  expect(fetchMock).toHaveBeenCalledTimes(4);
});

it("the widget never waits for a login and never uses another person's account", async () => {
  await expect(api.callPrivate('mini_app_unread', {}, { wallet: A })).rejects.toMatchObject({ code: 'not_signed_in' });
  api.bindPrivateIdentity({ account: account(B) });
  await expect(api.callPrivate('mini_app_unread', {}, { wallet: A })).rejects.toMatchObject({ code: 'not_signed_in' });
  expect(fetchMock).not.toHaveBeenCalled();
});

it('tells listeners when the person changes, not on every new account object', () => {
  const seen: (string | null)[] = [];
  api.onPrivateIdentity((w) => seen.push(w));
  api.bindPrivateIdentity({ wallet: B });
  api.bindPrivateIdentity({ account: account(B) });
  api.bindPrivateIdentity({});
  expect(seen).toEqual([B.toLowerCase(), null]);
});
