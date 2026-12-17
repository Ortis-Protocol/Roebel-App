// Shapes of /api/event-chat (apps/web/src/lib/event-chat). No wallet addresses ever reach the app here.

export interface EventChatPhoto {
  path: string;
  url: string;
  w: number;
  h: number;
}

export interface EventChatReaction {
  emoji: string;
  count: number;
  mine: boolean;
}

export interface EventChatMessage {
  id: string;
  member_id: string;
  name: string;
  username: string | null;
  avatar_url: string | null;
  organiser: boolean;
  own: boolean;
  body: string;
  photos: EventChatPhoto[];
  reply_to: { id: string; name: string; text: string } | null;
  reactions: EventChatReaction[];
  created_at: string;
  deleted: boolean;
  /** Only on this device: a message that has not reached the server yet. */
  delivery?: 'sending' | 'failed';
}

export interface EventChatState {
  event: { id: string; title: string; image_url: string | null; date: string | null };
  member: boolean;
  organiser: boolean;
  muted: boolean;
  removed: boolean;
  members: number;
  messages: EventChatMessage[];
  has_more: boolean;
}

export interface EventChatSummary {
  enabled: boolean;
  members: number;
  messages: number;
}

export interface EventChatInboxRow {
  event_id: string;
  title: string;
  image_url: string | null;
  event_date: string | null;
  muted: boolean;
  unread: number;
  last_at: string;
  preview: string | null;
}

export interface EventChatPerson {
  member_id: string;
  name: string;
  username: string | null;
  avatar_url: string | null;
  organiser: boolean;
  me: boolean;
}

export interface EventChatGalleryPhoto extends EventChatPhoto {
  name: string;
  created_at: string;
}
