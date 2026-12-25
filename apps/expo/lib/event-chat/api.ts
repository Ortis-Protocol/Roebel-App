// Client of POST /api/event-chat. Uses the 30-day chat session (lib/chat/session), so nobody signs
// per message. Photos go straight into the private bucket with a one-time upload token.
import * as FileSystem from 'expo-file-system/legacy';
import * as ImageManipulator from 'expo-image-manipulator';
import { decode } from 'base64-arraybuffer';
import { supabase } from '@/lib/supabase';
import { getApiBaseUrl, type SigningAccount } from '@/lib/signed-request';
import { ChatSessionError, clearChatSession, ensureChatSession } from '@/lib/chat/session';
import type {
  EventChatGalleryPhoto, EventChatInboxRow, EventChatMessage, EventChatPerson, EventChatState, EventChatSummary,
} from './types';

const TIMEOUT_MS = 20_000;
const PHOTO_MAX_EDGE = 1600;

export class EventChatError extends Error {
  constructor(public code: string, message: string) {
    super(message);
    this.name = 'EventChatError';
  }
}

/** Message for a snackbar; anything unexpected becomes a plain German sentence. */
export function eventChatErrorText(err: unknown): string {
  return err instanceof EventChatError ? err.message : 'Das hat nicht geklappt. Bitte versuche es noch einmal.';
}

/** Org member chats share this client and the chat screen; their id is `org-<account id>`. */
export const ORG_CHAT_PREFIX = 'org-';
export const orgChatId = (orgId: string) => `${ORG_CHAT_PREFIX}${orgId}`;
export const isOrgChatId = (id: string | null | undefined) => !!id && id.startsWith(ORG_CHAT_PREFIX);

/** Sends an org chat's call to /api/org-chat with `org_id`; event chats go to /api/event-chat as before. */
function route(body: Record<string, unknown>): { path: string; body: Record<string, unknown> } {
  const id = typeof body.event_id === 'string' ? body.event_id : '';
  if (body.kind === 'org' || isOrgChatId(id)) {
    const { event_id: _drop, kind: _kind, ...rest } = body;
    return { path: '/api/org-chat', body: id ? { ...rest, org_id: id.slice(ORG_CHAT_PREFIX.length) } : rest };
  }
  return { path: '/api/event-chat', body };
}

async function post<T>(raw: Record<string, unknown>, token?: string): Promise<{ status: number; data: T }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const { path, body } = route(raw);
  try {
    const res = await fetch(`${getApiBaseUrl()}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; data?: T; code?: string; message?: string } | null;
    if (res.ok && json?.ok) return { status: res.status, data: json.data as T };
    if (res.status === 401) return { status: 401, data: null as T };
    throw new EventChatError(json?.code ?? `HTTP_${res.status}`, json?.message ?? 'Der Server antwortet gerade nicht.');
  } catch (err) {
    if (err instanceof EventChatError) throw err;
    throw new EventChatError('NETWORK', 'Keine Verbindung. Bitte prüfe dein Internet.');
  } finally {
    clearTimeout(timer);
  }
}

type CallOptions = {
  /** Loading and polling: never shows a fingerprint prompt; throws NOT_SIGNED_IN instead. */
  background?: boolean;
};

async function call<T>(account: SigningAccount, body: Record<string, unknown>, opts: CallOptions = {}): Promise<T> {
  try {
    const first = await post<T>(body, await ensureChatSession(account, { background: opts.background }));
    if (first.status !== 401) return first.data;
    await clearChatSession(account.address);
    const second = await post<T>(body, await ensureChatSession(account, { force: true, background: opts.background }));
    if (second.status !== 401) return second.data;
  } catch (err) {
    if (err instanceof ChatSessionError) {
      if (err.code === 'network') throw new EventChatError('NETWORK', 'Keine Verbindung. Bitte prüfe dein Internet.');
      throw new EventChatError('NOT_SIGNED_IN', 'Die Anmeldung beim Chat hat nicht geklappt.');
    }
    throw err;
  }
  throw new EventChatError('NOT_SIGNED_IN', 'Bitte melde dich erneut an.');
}

// Chats this person is in, as far as this app start knows. Saves the invitation after "Interessiert".
const joined = new Set<string>();
export const knownMember = (eventId: string) => joined.has(eventId);
function remember(state: EventChatState): EventChatState {
  if (state.member) joined.add(state.event.id);
  else joined.delete(state.event.id);
  return state;
}

export async function fetchSummary(eventId: string): Promise<EventChatSummary> {
  return (await post<EventChatSummary>({ action: 'summary', event_id: eventId })).data;
}

export async function openChat(account: SigningAccount, eventId: string): Promise<EventChatState> {
  return remember(await call<EventChatState>(account, { action: 'open', event_id: eventId }, { background: true }));
}

export async function joinChat(account: SigningAccount, eventId: string): Promise<EventChatState> {
  return remember(await call<EventChatState>(account, { action: 'join', event_id: eventId }));
}

export async function leaveChat(account: SigningAccount, eventId: string): Promise<void> {
  await call(account, { action: 'leave', event_id: eventId });
  joined.delete(eventId);
}

export function fetchMessages(account: SigningAccount, eventId: string, before?: string) {
  return call<{ messages: EventChatMessage[]; has_more: boolean }>(account, { action: 'messages', event_id: eventId, before }, { background: true });
}

export function fetchPhotos(account: SigningAccount, eventId: string, before?: string) {
  return call<{ photos: EventChatGalleryPhoto[]; next_before: string | null }>(account, { action: 'photos', event_id: eventId, before }, { background: true });
}

export async function fetchPeople(account: SigningAccount, eventId: string): Promise<{ people: EventChatPerson[] }> {
  return call(account, { action: 'members', event_id: eventId }, { background: true });
}

export type OrgChatFace = { id: string; name: string; avatar_url: string | null };

/** Up to three people in an org's group chat (photos first) for the stacked preview. Never prompts. */
export function fetchOrgChatFaces(account: SigningAccount, orgId: string) {
  return call<{ faces: OrgChatFace[]; total: number }>(account, { action: 'faces', event_id: orgChatId(orgId) }, { background: true });
}

export async function fetchInbox(account: SigningAccount): Promise<EventChatInboxRow[]> {
  const [events, orgs] = await Promise.all([
    call<{ chats: EventChatInboxRow[] }>(account, { action: 'inbox' }, { background: true }),
    // Org group chats: an older server or a closed flag must not empty the event chats.
    call<{ chats: EventChatInboxRow[] }>(account, { action: 'inbox', kind: 'org' }, { background: true }).catch(() => ({ chats: [] })),
  ]);
  const chats = [...events.chats, ...orgs.chats].sort((a, b) => b.last_at.localeCompare(a.last_at));
  chats.forEach((c) => joined.add(c.event_id));
  return chats;
}

export type SentPhoto = { path: string; w: number; h: number };
export type PickedPhoto = { uri: string; width: number; height: number };

export function sendMessage(
  account: SigningAccount,
  eventId: string,
  m: { id: string; body: string; photos: SentPhoto[]; replyToId?: string },
) {
  return call<{ id: string }>(account, { action: 'send', event_id: eventId, id: m.id, body: m.body, photos: m.photos, reply_to_id: m.replyToId });
}

export const reactToMessage = (account: SigningAccount, eventId: string, messageId: string, emoji: string, on: boolean) =>
  call(account, { action: 'react', event_id: eventId, message_id: messageId, emoji, on });
export const deleteMessage = (account: SigningAccount, eventId: string, messageId: string) =>
  call(account, { action: 'delete', event_id: eventId, message_id: messageId });
export const reportMessage = (account: SigningAccount, eventId: string, messageId: string) =>
  call(account, { action: 'report', event_id: eventId, message_id: messageId });
export const setMuted = (account: SigningAccount, eventId: string, on: boolean) =>
  call(account, { action: 'mute', event_id: eventId, on });
export const removePerson = (account: SigningAccount, eventId: string, memberId: string) =>
  call(account, { action: 'remove', event_id: eventId, member_id: memberId });

/**
 * Re-encodes and uploads photos. Re-encoding also drops the camera metadata (GPS position), so a
 * photo that cannot be re-encoded is refused rather than sent as it is.
 */
export async function uploadPhotos(account: SigningAccount, eventId: string, picked: PickedPhoto[]): Promise<SentPhoto[]> {
  if (picked.length === 0) return [];
  const { uploads } = await call<{ uploads: { path: string; token: string }[] }>(account, {
    action: 'upload', event_id: eventId, count: picked.length,
  });
  const sent: SentPhoto[] = [];
  // One after the other: six decoded photos at once are too much memory for older phones.
  for (const [i, photo] of picked.entries()) {
    const landscape = photo.width >= photo.height;
    const tooBig = Math.max(photo.width, photo.height) > PHOTO_MAX_EDGE;
    const image = await ImageManipulator.manipulateAsync(
      photo.uri,
      tooBig ? [{ resize: landscape ? { width: PHOTO_MAX_EDGE } : { height: PHOTO_MAX_EDGE } }] : [],
      { compress: 0.78, format: ImageManipulator.SaveFormat.JPEG },
    );
    const base64 = await FileSystem.readAsStringAsync(image.uri, { encoding: FileSystem.EncodingType.Base64 });
    const { error } = await supabase.storage.from('event-chat')
      .uploadToSignedUrl(uploads[i].path, uploads[i].token, decode(base64), { contentType: 'image/jpeg' });
    if (error) throw new EventChatError('UPLOAD', 'Die Fotos konnten nicht hochgeladen werden.');
    sent.push({ path: uploads[i].path, w: image.width, h: image.height });
  }
  return sent;
}
