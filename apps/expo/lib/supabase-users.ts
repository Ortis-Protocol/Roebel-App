import { supabase } from './supabase';
import { createPersonalAccount } from './supabase-accounts';
import type { SigningAccount } from './org-membership';
import { Events, track } from './analytics';
import { callPrivate } from './private-api';
import type { UserRecord, UserTier } from './types';

type ContactData = { email: string | null; phone_number: string | null };
/** Contact data is not part of the public `users` row; it is laid over the own record here. */
let ownContact: ({ wallet: string } & ContactData) | null = null;

/** The own record including email and phone number, as far as they are known on this device. */
export function withOwnContact<T extends UserRecord | null>(record: T): T {
  if (!record || ownContact?.wallet !== record.wallet_address.toLowerCase()) return record;
  return {
    ...record,
    email: ownContact.email ?? record.email,
    phone_number: ownContact.phone_number ?? record.phone_number,
  };
}

/**
 * Loads the own email and phone number, and stores the login's email when it is new or changed.
 * Null when they cannot be read right now (never prompts).
 */
export async function syncOwnContact(walletAddress: string, loginEmail?: string): Promise<ContactData | null> {
  const wallet = walletAddress.toLowerCase();
  if (ownContact?.wallet !== wallet) ownContact = null;
  if (loginEmail) ownContact = { wallet, email: loginEmail, phone_number: ownContact?.phone_number ?? null };
  try {
    const stored = await callPrivate<ContactData>('profile', {}, { wallet });
    ownContact = { wallet, email: loginEmail ?? stored.email, phone_number: stored.phone_number };
    if (loginEmail && loginEmail !== stored.email) await callPrivate('profile_email', { email: loginEmail }, { wallet });
  } catch (error) {
    console.warn('Own contact data not synced:', error);
  }
  return ownContact;
}

/**
 * Fetch user by wallet address
 */
export async function fetchUserByWallet(walletAddress: string): Promise<UserRecord | null> {
  const { data, error } = await supabase
    .from('users')
    .select('*')
    .eq('wallet_address', walletAddress.toLowerCase())
    .single();

  if (error) {
    if (error.code === 'PGRST116') return null; // No rows found
    console.error('Error fetching user:', error);
    return null;
  }

  return withOwnContact(data as UserRecord);
}

/**
 * Create or fetch user on login.
 * First login: creates with tier='tourist' and a personal account.
 * Returning login: updates last_login_at only (preserves tier). The email is stored by syncOwnContact.
 *
 * `account` is the caller's thirdweb account (in scope on every client-side
 * login path) — it signs the org-membership request that creates the new
 * user's personal account. When absent (e.g. a server-side caller with no
 * wallet to sign with), the personal account step is skipped; that has
 * always been non-fatal here, same as an insert failure was before.
 */
export async function upsertUser(
  walletAddress: string,
  authProvider?: string,
  account?: SigningAccount,
): Promise<UserRecord | null> {
  const normalizedAddress = walletAddress.toLowerCase();

  // Try to fetch existing user first
  const existing = await fetchUserByWallet(normalizedAddress);
  if (existing) {
    const updates: Record<string, unknown> = { last_login_at: new Date().toISOString() };
    if (authProvider && !existing.auth_provider) updates.auth_provider = authProvider;

    const { data, error } = await supabase
      .from('users')
      .update(updates)
      .eq('wallet_address', normalizedAddress)
      .select()
      .single();

    if (error) {
      console.error('Error updating user login:', error);
      return existing;
    }
    return withOwnContact(data as UserRecord);
  }

  // Create new user with default tier 'tourist'
  const { data, error } = await supabase
    .from('users')
    .insert({
      wallet_address: normalizedAddress,
      tier: 'tourist' as UserTier,
      ...(authProvider && { auth_provider: authProvider }),
    })
    .select()
    .single();

  if (error) {
    console.error('Error creating user:', error);
    return null;
  }

  const newUser = data as UserRecord;

  // Create personal account for new user — signed by their wallet.
  const displayName = newUser.username || normalizedAddress.slice(0, 10) + '...';
  if (account) {
    await createPersonalAccount(account, displayName, newUser.profile_picture_url);
  } else {
    console.warn('upsertUser: no signing account provided — skipping personal account creation');
  }

  // Re-fetch to get active_account_id
  return fetchUserByWallet(normalizedAddress);
}

/**
 * Update user profile fields (username, bio, profile picture)
 */
export async function updateUserProfile(
  walletAddress: string,
  updates: Partial<Pick<UserRecord, 'username' | 'display_name' | 'bio' | 'profile_picture_url' | 'cover_image_url' | 'neighborhood' | 'interests' | 'privacy_settings'>>
): Promise<UserRecord | null> {
  const { data, error } = await supabase
    .from('users')
    .update(updates)
    .eq('wallet_address', walletAddress.toLowerCase())
    .select()
    .single();

  if (error) {
    console.error('Error updating user profile:', error);
    throw error;
  }

  return withOwnContact(data as UserRecord);
}

/**
 * Update user tier (called when verification status changes)
 */
export async function updateUserTier(
  walletAddress: string,
  tier: UserTier,
  isVerifiedCitizen?: boolean
): Promise<void> {
  const updates: Record<string, unknown> = { tier };
  if (isVerifiedCitizen !== undefined) {
    updates.is_verified_citizen = isVerifiedCitizen;
    if (isVerifiedCitizen) {
      updates.citizen_verification_date = new Date().toISOString();
      updates.verification_status = 'approved';
    }
  }

  const { error } = await supabase
    .from('users')
    .update(updates)
    .eq('wallet_address', walletAddress.toLowerCase());

  if (error) {
    console.error('Error updating user tier:', error);
    throw error;
  }
}

// Backward compatibility alias
export const updateUserRole = updateUserTier;

/**
 * Persist Mecky onboarding results.
 * Always stamps onboarding_completed_at so the full wizard never re-opens.
 * Only stamps terms_accepted_at when the user taps "Akzeptieren" on the consent screen;
 * leaving it null triggers the consent-only re-prompt on every subsequent cold start.
 */
export async function updateUserOnboarding(
  walletAddress: string,
  updates: {
    username?: string | null;
    displayName?: string | null;
    preferredRole?: 'buerger' | 'tourist' | 'organisation' | null;
    termsAccepted?: boolean;
    markCompleted?: boolean;
  }
): Promise<UserRecord | null> {
  const patch: Record<string, unknown> = {};
  if (updates.username !== undefined) patch.username = updates.username;
  if (updates.displayName !== undefined) patch.display_name = updates.displayName;
  if (updates.preferredRole !== undefined) patch.preferred_role = updates.preferredRole;
  if (updates.markCompleted) patch.onboarding_completed_at = new Date().toISOString();
  if (updates.termsAccepted) patch.terms_accepted_at = new Date().toISOString();

  if (Object.keys(patch).length === 0) return null;

  const { data, error } = await supabase
    .from('users')
    .update(patch)
    .eq('wallet_address', walletAddress.toLowerCase())
    .select()
    .single();

  if (error) {
    console.error('updateUserOnboarding failed', {
      code: error.code,
      message: error.message,
      details: error.details,
      hint: error.hint,
      patch,
      walletAddress: walletAddress.toLowerCase(),
    });
    throw error;
  }

  if (updates.markCompleted) {
    track(Events.ONBOARDING_COMPLETED, {
      preferred_role: updates.preferredRole ?? null,
      terms_accepted: !!updates.termsAccepted,
    });
  }

  return withOwnContact(data as UserRecord);
}

/**
 * Marks this wallet's user row as XMTP-reachable. Other clients read
 * `xmtp_registered_at` as the rail-selection signal (see lib/xmtp/transport.ts):
 * a peer without it keeps receiving DMs over the Supabase rail even if their
 * wallet is XMTP-registered via a third-party app.
 */
export async function markUserXmtpRegistered(walletAddress: string): Promise<void> {
  const { error } = await supabase
    .from('users')
    .update({ xmtp_registered_at: new Date().toISOString() } as any)
    .eq('wallet_address', walletAddress.toLowerCase());
  if (error) console.error('markUserXmtpRegistered error:', error);
}

/**
 * Reverse of markUserXmtpRegistered: this wallet is no longer reachable over
 * XMTP because its identity is bound to a chain the app no longer signs on
 * (see lib/xmtp/chain-lock.ts). Clearing the flag stops peers from preferring
 * the XMTP rail for it and stops this device auto-consenting to a registration
 * the network will refuse.
 */
export async function clearUserXmtpRegistered(walletAddress: string): Promise<void> {
  const { error } = await supabase
    .from('users')
    .update({ xmtp_registered_at: null } as any)
    .eq('wallet_address', walletAddress.toLowerCase());
  if (error) console.error('clearUserXmtpRegistered error:', error);
}
