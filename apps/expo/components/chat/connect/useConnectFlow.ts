import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Share } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { useChatAccount, useChatActions } from '@/context/ChatContext';
import type { ChatConnector, ChatConnectorList } from '@/lib/chat/api';
import { serviceForConnector, type ConnectorService } from '@/lib/chat/connector-catalog';
import {
  claimMcpReturn, googleResultFromUrl, mcpReturnFromParams, mcpReturnFromUrl, microsoftResultFromUrl, type McpReturn,
} from '@/lib/chat/connections';
import type { ConnectPhase } from './ConnectSheet';

const RETURN_PATH = 'chat/settings/connections';
/** Link an organisation's Microsoft 365 admin opens once to approve Ortis for everyone. */
const ADMIN_CONSENT_LINK = 'https://www.roebel.app/api/chat/connectors/microsoft/admin-consent?go=1';
/** Each step stays readable even when the server answers at once. */
const MIN_STEP_MS = 1300;

export interface ConnectTarget {
  service: ConnectorService;
  connector: ChatConnector | null;
  phase: ConnectPhase;
  message: string | null;
  /** Microsoft: the organisation's IT has to approve first. */
  needsAdmin?: boolean;
}

class Cancelled extends Error {}

// Shared by every instance of the screen: on Android the sign-in also comes back as a deep link, which
// may mount the screen again (or start the app).
let signingIn = false;
let pendingService: ConnectorService | null = null;

export const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

async function atLeast<T>(work: Promise<T>, ms = MIN_STEP_MS): Promise<T> {
  const [result] = await Promise.all([work, new Promise((r) => setTimeout(r, ms))]);
  return result;
}

export function shareMicrosoftAdminLink(): void {
  Share.share({
    message: `Bitte gib die App „Ortis“ einmal für unser Microsoft 365 frei (Outlook-Mail und -Kalender für unseren Assistenten): ${ADMIN_CONSENT_LINK}`,
  }).catch(() => {});
}

/** State and steps of the connect sheet. `reload` refreshes the list behind it and returns it. */
export function useConnectFlow(reload: () => Promise<ChatConnectorList | null>) {
  const account = useChatAccount();
  const router = useRouter();
  const { startMcpConnect, completeMcpConnect, refreshConnector, startGoogleConnect, startMicrosoftConnect } = useChatActions();
  const params = useLocalSearchParams<{ mcp?: string; code?: string; state?: string; google?: string; microsoft?: string }>();
  const [target, setTarget] = useState<ConnectTarget | null>(null);
  /** Closing the sheet or starting again ends the hold of an older run on it. */
  const run = useRef(0);

  const close = useCallback(() => {
    run.current += 1;
    setTarget(null);
  }, []);

  const open = useCallback((service: ConnectorService, connector: ChatConnector | null) => {
    run.current += 1;
    setTarget({
      service, connector,
      phase: !connector ? 'intro' : connector.status === 'active' ? 'done' : 'error',
      message: connector?.status === 'active' ? null : connector?.lastError ?? null,
    });
  }, []);

  /** Signed in at the service: redeem the code, then load what the service offers. */
  const finishMcp = useCallback(
    async (ret: McpReturn, step: (phase: ConnectPhase) => void): Promise<ChatConnector> => {
      if (ret.result !== 'ready') {
        if (ret.result === 'cancelled') throw new Cancelled();
        throw new Error('Die Anmeldung wurde nicht abgeschlossen.');
      }
      if (!claimMcpReturn(ret.state)) throw new Cancelled();
      step('verify');
      const created = await atLeast(completeMcpConnect({ code: ret.code, state: ret.state }));
      step('tools');
      return atLeast(refreshConnector(created.id));
    },
    [completeMcpConnect, refreshConnector],
  );

  const settle = useCallback(
    async (id: number, service: ConnectorService, work: (step: (phase: ConnectPhase) => void) => Promise<ChatConnector>) => {
      const show = (next: Omit<ConnectTarget, 'service'>) => {
        if (run.current === id) setTarget({ service, ...next });
      };
      try {
        const connector = await work((phase) => show({ phase, connector: null, message: null }));
        const ok = connector.status === 'active';
        if (run.current === id) {
          Haptics.notificationAsync(ok ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error).catch(() => {});
        }
        show({ phase: ok ? 'done' : 'error', connector, message: ok ? null : connector.lastError });
      } catch (err) {
        if (err instanceof Cancelled) show({ phase: 'intro', connector: null, message: 'Anmeldung abgebrochen. Du kannst es jederzeit noch einmal versuchen.' });
        else {
          show({
            phase: 'error', connector: null, message: errorText(err, `${service.name} konnte nicht verbunden werden.`),
            needsAdmin: (err as { needsAdmin?: boolean } | null)?.needsAdmin,
          });
        }
      } finally {
        await reload();
      }
    },
    [reload],
  );

  const connect = useCallback(
    async (service: ConnectorService, opts: { mailRead?: boolean } = {}) => {
      if (signingIn) return;
      signingIn = true;
      pendingService = service;
      const id = ++run.current;
      const signIn = async (url: string, returnUrl: string) => {
        const result = await WebBrowser.openAuthSessionAsync(url, returnUrl, { showInRecents: true });
        if (result.type !== 'success') throw new Cancelled();
        return result.url;
      };
      try {
        await settle(id, service, async (step) => {
          step('secure');
          const returnUrl = Linking.createURL(RETURN_PATH);
          if (service.kind === 'mcp') {
            const at = service.url ? { name: service.name, url: service.url } : { service: service.id };
            const back = mcpReturnFromUrl(await signIn(await atLeast(startMcpConnect(at, returnUrl)), returnUrl));
            return finishMcp(back ?? { result: 'error' }, step);
          }
          const isGoogle = service.kind === 'google';
          const back = await signIn(await atLeast(isGoogle ? startGoogleConnect(returnUrl, opts) : startMicrosoftConnect(returnUrl)), returnUrl);
          const result = isGoogle ? googleResultFromUrl(back) : microsoftResultFromUrl(back);
          if (result === 'cancelled') throw new Cancelled();
          if (result === 'admin') throw Object.assign(new Error('Eure IT muss die App einmal für eure Organisation freigeben.'), { needsAdmin: true });
          if (result !== 'ok') throw new Error(`${service.name} konnte nicht verbunden werden.`);
          step('verify');
          const list = await atLeast(reload());
          const found = list?.connectors.find((c) => c.kind === service.kind);
          if (!found) throw new Error(`${service.name} konnte nicht verbunden werden.`);
          return found;
        });
      } finally {
        signingIn = false;
      }
    },
    [settle, finishMcp, reload, startMcpConnect, startGoogleConnect, startMicrosoftConnect],
  );

  // The sign-in came back as a deep link without a waiting browser session (Android, or the app was
  // closed meanwhile): finish it here.
  const { mcp, code, state } = params;
  useEffect(() => {
    const back = mcpReturnFromParams({ mcp, code, state });
    if (!back || !account) return;
    router.setParams({ mcp: undefined, code: undefined, state: undefined });
    if (signingIn || back.result !== 'ready') return;
    const service = pendingService;
    const id = ++run.current;
    if (service) void settle(id, service, (step) => finishMcp(back, step));
    else {
      finishMcp(back, () => {})
        .then((connector) => {
          if (run.current === id) open(serviceForConnector(connector), connector);
        })
        .catch(() => {})
        .finally(() => void reload());
    }
  }, [mcp, code, state, account, router, settle, finishMcp, open, reload]);

  // Google and Microsoft finish on the server; a late deep link only needs a fresh list.
  useEffect(() => {
    if (Platform.OS === 'android' && !signingIn && (params.google === 'ok' || params.microsoft === 'ok')) void reload();
  }, [params.google, params.microsoft, reload]);

  return { target, setTarget, open, close, connect };
}
