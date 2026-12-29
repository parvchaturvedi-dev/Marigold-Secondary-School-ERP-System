import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from './api';

const moduleStateEventName = (namespace) => `mgps-erp-module-state:${namespace}`;
const AUTH_STORAGE_KEY = 'mgps_erp_auth_session';
const CACHE_TTL_MS = 10_000;
const MAX_CACHE_ENTRIES = 50;
const stateCache = new Map();
const pendingLoads = new Map();
const cacheVersions = new Map();
const stateRevisions = new Map();
const writeQueues = new Map();

const getCacheKey = (namespace) => {
  let scope = 'anonymous';
  try {
    const session = JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || 'null');
    if (session?.username && session?.role) {
      scope = `${session.role}:${session.username}:${session.selectedStudentId || ''}`;
    }
  } catch {
    return null;
  }

  return `${scope}:${namespace}`;
};

const bumpCacheVersion = (key) => {
  cacheVersions.set(key, (cacheVersions.get(key) || 0) + 1);
};

const storeCachedValue = (key, value) => {
  stateCache.delete(key);
  stateCache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });

  while (stateCache.size > MAX_CACHE_ENTRIES) {
    stateCache.delete(stateCache.keys().next().value);
  }
};

const clearStateCache = () => {
  for (const key of new Set([...stateCache.keys(), ...pendingLoads.keys()])) {
    bumpCacheVersion(key);
  }
  stateCache.clear();
};

if (typeof window !== 'undefined') {
  window.addEventListener('mgps-erp-session-updated', clearStateCache);
  window.addEventListener('storage', (event) => {
    if (event.key === AUTH_STORAGE_KEY) clearStateCache();
  });
}

export const useMongoState = (namespace, initialValue) => {
  const [value, setValue] = useState(initialValue);
  const valueRef = useRef(initialValue);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let isMounted = true;

    const loadValue = async () => {
      setIsLoading(true);
      setError('');
      const cacheKey = getCacheKey(namespace);
      const cached = cacheKey ? stateCache.get(cacheKey) : null;

      if (cached && cached.expiresAt > Date.now()) {
        if (isMounted && cached.value !== null && cached.value !== undefined) {
          valueRef.current = cached.value;
          setValue(cached.value);
        }
        if (isMounted) setIsLoading(false);
        return;
      }

      if (cached) stateCache.delete(cacheKey);

      try {
        const version = cacheKey ? cacheVersions.get(cacheKey) || 0 : 0;
        let request = cacheKey ? pendingLoads.get(cacheKey) : null;

        if (!request) {
          request = apiFetch(`/module-state/${encodeURIComponent(namespace)}`)
            .then((payload) => {
              if (cacheKey) stateRevisions.set(cacheKey, payload?.updatedAt || null);
              return payload?.value ?? null;
            })
            .finally(() => {
              if (cacheKey && pendingLoads.get(cacheKey) === request) {
                pendingLoads.delete(cacheKey);
              }
            });
          if (cacheKey) pendingLoads.set(cacheKey, request);
        }

        const nextValue = await request;
        const cacheIsCurrent =
          !cacheKey || (cacheVersions.get(cacheKey) || 0) === version;

        if (cacheKey && cacheIsCurrent) storeCachedValue(cacheKey, nextValue);
        if (isMounted && cacheIsCurrent && nextValue !== null && nextValue !== undefined) {
          valueRef.current = nextValue;
          setValue(nextValue);
        }
      } catch (loadError) {
        if (isMounted) setError(loadError.message);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    const handleNamespaceUpdate = (event) => {
      if (event.detail?.__moduleStateInvalidation === true) {
        const cacheKey = getCacheKey(namespace);
        if (cacheKey) {
          bumpCacheVersion(cacheKey);
          stateCache.delete(cacheKey);
          pendingLoads.delete(cacheKey);
        }
        loadValue();
        return;
      }

      const cacheKey = getCacheKey(namespace);
      if (cacheKey) {
        bumpCacheVersion(cacheKey);
        storeCachedValue(cacheKey, event.detail);
      }
      valueRef.current = event.detail;
      setValue(event.detail);
    };

    const handleRealtimeReconnect = () => {
      const cacheKey = getCacheKey(namespace);
      if (cacheKey) {
            stateRevisions.delete(cacheKey);
        bumpCacheVersion(cacheKey);
        stateCache.delete(cacheKey);
        pendingLoads.delete(cacheKey);
      }
      loadValue();
    };

    loadValue();
    window.addEventListener(moduleStateEventName(namespace), handleNamespaceUpdate);
    window.addEventListener('mgps-erp-reconnected', handleRealtimeReconnect);

    return () => {
      isMounted = false;
      window.removeEventListener(moduleStateEventName(namespace), handleNamespaceUpdate);
      window.removeEventListener('mgps-erp-reconnected', handleRealtimeReconnect);
    };
  }, [namespace]);

  const persistValue = useCallback(
    (updater) => {
      const nextValue = typeof updater === 'function' ? updater(valueRef.current) : updater;
      valueRef.current = nextValue;
      setValue(nextValue);

      const cacheKey = getCacheKey(namespace);
      if (cacheKey) {
        bumpCacheVersion(cacheKey);
        storeCachedValue(cacheKey, nextValue);
      }

      const previousWrite = cacheKey ? writeQueues.get(cacheKey) : null;
      const save = async () => {
        const expectedUpdatedAt = cacheKey ? stateRevisions.get(cacheKey) : null;
        const payload = await apiFetch(`/module-state/${encodeURIComponent(namespace)}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ value: nextValue, expectedUpdatedAt }),
        });
        if (cacheKey) stateRevisions.set(cacheKey, payload?.updatedAt || null);
      };
      const queuedWrite = (previousWrite || Promise.resolve()).catch(() => {}).then(save).catch((saveError) => {
          setError(saveError.message);
          if (cacheKey) {
            stateRevisions.delete(cacheKey);
            bumpCacheVersion(cacheKey);
            stateCache.delete(cacheKey);
            pendingLoads.delete(cacheKey);
          }
          window.dispatchEvent(new CustomEvent(moduleStateEventName(namespace), {
            detail: { __moduleStateInvalidation: true },
          }));
          if (saveError.response?.status === 409 && saveError.response?.data?.value !== undefined) {
            valueRef.current = saveError.response.data.value;
            setValue(saveError.response.data.value);
            if (cacheKey) {
              stateRevisions.set(cacheKey, saveError.response.data.updatedAt || null);
              storeCachedValue(cacheKey, saveError.response.data.value);
            }
            window.dispatchEvent(new CustomEvent(moduleStateEventName(namespace), {
              detail: saveError.response.data.value,
            }));
            setError('Data changed in another session. Latest version loaded; please apply your change again.');
          }
        }).finally(() => {
          if (cacheKey && writeQueues.get(cacheKey) === queuedWrite) writeQueues.delete(cacheKey);
        });
      if (cacheKey) writeQueues.set(cacheKey, queuedWrite);

      window.dispatchEvent(
        new CustomEvent(moduleStateEventName(namespace), {
          detail: nextValue,
        })
      );
    },
    [namespace]
  );

  return [value, persistValue, { isLoading, error }];
};
