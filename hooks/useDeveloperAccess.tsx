import { setDeveloperNsfwSession } from '@/utils/contentFilter';
import {
  getDevAuthBaseUrl,
  lockDeveloperSession,
  unlockDeveloperWithPassphrase,
  verifyStoredDeveloperSession,
} from '@/utils/developerAuth';
import { useQueryClient } from '@tanstack/react-query';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, AppStateStatus } from 'react-native';

interface DeveloperAccessContextValue {
  isDeveloper: boolean;
  isReady: boolean;
  isVerifying: boolean;
  authConfigured: boolean;
  unlock: (passphrase: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  lock: () => Promise<void>;
  refreshVerification: () => Promise<void>;
}

const DeveloperAccessContext = createContext<DeveloperAccessContextValue | null>(null);

const REVERIFY_COOLDOWN_MS = 60 * 1000;

export function DeveloperAccessProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [isDeveloper, setIsDeveloper] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const isDeveloperRef = useRef(false);
  const lastVerifiedAtRef = useRef(0);

  const authConfigured = useMemo(() => Boolean(getDevAuthBaseUrl()), []);

  const syncState = useCallback(
    (nextAuthorized: boolean) => {
      const changed = isDeveloperRef.current !== nextAuthorized;
      isDeveloperRef.current = nextAuthorized;
      setIsDeveloper(nextAuthorized);
      if (changed) {
        queryClient.clear();
      }
    },
    [queryClient]
  );

  const refreshVerification = useCallback(async () => {
    setIsVerifying(true);
    try {
      const result = await verifyStoredDeveloperSession();
      lastVerifiedAtRef.current = Date.now();
      syncState(result.authorized);
    } finally {
      setIsVerifying(false);
      setIsReady(true);
    }
  }, [syncState]);

  useEffect(() => {
    void refreshVerification();
  }, [refreshVerification]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState !== 'active') return;
      if (Date.now() - lastVerifiedAtRef.current < REVERIFY_COOLDOWN_MS) return;
      void refreshVerification();
    });
    return () => sub.remove();
  }, [refreshVerification]);

  const unlock = useCallback(
    async (passphrase: string) => {
      setIsVerifying(true);
      try {
        const res = await unlockDeveloperWithPassphrase(passphrase);
        if (res.ok) {
          syncState(true);
          lastVerifiedAtRef.current = Date.now();
        }
        return res;
      } finally {
        setIsVerifying(false);
      }
    },
    [syncState]
  );

  const lock = useCallback(async () => {
    setDeveloperNsfwSession(null, false);
    await lockDeveloperSession();
    syncState(false);
  }, [syncState]);

  const value = useMemo<DeveloperAccessContextValue>(
    () => ({
      isDeveloper,
      isReady,
      isVerifying,
      authConfigured,
      unlock,
      lock,
      refreshVerification,
    }),
    [isDeveloper, isReady, isVerifying, authConfigured, unlock, lock, refreshVerification]
  );

  return (
    <DeveloperAccessContext.Provider value={value}>{children}</DeveloperAccessContext.Provider>
  );
}

export function useDeveloperAccess(): DeveloperAccessContextValue {
  const ctx = useContext(DeveloperAccessContext);
  if (!ctx) {
    throw new Error('useDeveloperAccess must be used inside DeveloperAccessProvider');
  }
  return ctx;
}
