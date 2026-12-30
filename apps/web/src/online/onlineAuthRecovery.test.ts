import { describe, expect, it, vi } from 'vitest';
import type { StorageLike } from '../profile';
import { ONLINE_SESSION_STORAGE_KEY, createOnlineStore } from './onlineStore';
import type { OnlineUserProfile } from './onlineTypes';

function createMemoryStorage(initial?: Record<string, string>): StorageLike & {
  dump(): Record<string, string>;
} {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

function makeFakeUser(overrides?: Partial<OnlineUserProfile>): OnlineUserProfile {
  return {
    userId: '11111111-1111-4111-8111-111111111111',
    username: 'PERSISTENT_ACE',
    friendCode: 'DSA-KEEP99',
    level: 4,
    totalXp: 420,
    appearance: {
      primaryColor: '#2563eb',
      accentColor: '#67e8f9',
      visorColor: '#0f172a',
      accessory: 'fin',
    },
    ...overrides,
  };
}

function makeFakeSocket() {
  const handlers = new Map<string, Array<(...args: unknown[]) => void>>();
  return {
    connected: false,
    on(event: string, fn: (...args: unknown[]) => void) {
      const list = handlers.get(event) ?? [];
      list.push(fn);
      handlers.set(event, list);
      return this;
    },
    off(event: string, fn?: (...args: unknown[]) => void) {
      if (!fn) {
        handlers.delete(event);
      } else {
        handlers.set(
          event,
          (handlers.get(event) ?? []).filter((f) => f !== fn),
        );
      }
      return this;
    },
    emit: vi.fn(),
    removeAllListeners() {
      handlers.clear();
      return this;
    },
    disconnect: vi.fn(),
    trigger(event: string, ...args: unknown[]) {
      for (const fn of handlers.get(event) ?? []) {
        fn(...args);
      }
    },
  };
}

describe('Stabilization Phase 1 Bug 3: Guest session preservation during outages', () => {
  const existingSession = {
    token: 'valid-existing-session-token',
    userId: '11111111-1111-4111-8111-111111111111',
  };

  it('preserves stored token and does not create a replacement guest when server is unavailable', async () => {
    const storage = createMemoryStorage({
      [ONLINE_SESSION_STORAGE_KEY]: JSON.stringify(existingSession),
    });
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    const store = createOnlineStore({
      serverUrl: 'http://127.0.0.1:3001',
      storage,
      fetchImpl: fetchMock as unknown as typeof fetch,
      socketFactory: () => {
        throw new Error('socket should not connect when /api/auth/me fails');
      },
    });

    await store.bootstrapSession({ username: 'LOCAL_NAME' });

    expect(store.getState().status).toBe('UNAVAILABLE');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://127.0.0.1:3001/api/auth/me');
    expect(JSON.parse(storage.getItem(ONLINE_SESSION_STORAGE_KEY)!)).toEqual(existingSession);
  });

  it('preserves stored token and aborts cleanly on network timeout without creating a new guest', async () => {
    const storage = createMemoryStorage({
      [ONLINE_SESSION_STORAGE_KEY]: JSON.stringify(existingSession),
    });
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (signal?.aborted) {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
          return;
        }
        signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      });
    });

    const store = createOnlineStore({
      serverUrl: 'http://127.0.0.1:3001',
      storage,
      fetchImpl: fetchMock as unknown as typeof fetch,
      requestTimeoutMs: 25,
      socketFactory: () => makeFakeSocket() as never,
    });

    await store.bootstrapSession({ username: 'LOCAL_NAME' });

    expect(store.getState().status).toBe('UNAVAILABLE');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(storage.getItem(ONLINE_SESSION_STORAGE_KEY)!)).toEqual(existingSession);
  });

  it('preserves stored token on HTTP 403, 404, and 500 without calling /api/auth/guest', async () => {
    for (const status of [403, 404, 500] as const) {
      const storage = createMemoryStorage({
        [ONLINE_SESSION_STORAGE_KEY]: JSON.stringify(existingSession),
      });
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ error: { code: `ERR_${status}`, message: `HTTP ${status}` } }),
          {
            status,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      );

      const store = createOnlineStore({
        serverUrl: 'http://127.0.0.1:3001',
        storage,
        fetchImpl: fetchMock as unknown as typeof fetch,
        socketFactory: () => makeFakeSocket() as never,
      });

      await store.bootstrapSession({ username: 'LOCAL_NAME' });

      expect(store.getState().status).toBe('UNAVAILABLE');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0]?.[0]).toBe('http://127.0.0.1:3001/api/auth/me');
      expect(JSON.parse(storage.getItem(ONLINE_SESSION_STORAGE_KEY)!)).toEqual(existingSession);
    }
  });

  it('discards stored token only on explicit HTTP 401 and allocates a fresh guest session', async () => {
    const storage = createMemoryStorage({
      [ONLINE_SESSION_STORAGE_KEY]: JSON.stringify(existingSession),
    });
    const replacementUser = makeFakeUser({
      userId: '22222222-2222-4222-8222-222222222222',
      username: 'RUNNER_401',
      friendCode: 'DSA-NEW401',
    });
    const fakeSock = makeFakeSocket();

    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/api/auth/me')) {
        return new Response(
          JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Expired token' } }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/auth/guest')) {
        return new Response(
          JSON.stringify({ token: 'fresh-guest-token', user: replacementUser }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          friends: [],
          incomingRequests: [],
          outgoingRequests: [],
          roomInvitations: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const store = createOnlineStore({
      serverUrl: 'http://127.0.0.1:3001',
      storage,
      fetchImpl: fetchMock as unknown as typeof fetch,
      socketFactory: () => {
        setTimeout(() => {
          fakeSock.connected = true;
          fakeSock.trigger('connect');
        }, 0);
        return fakeSock as never;
      },
    });

    await store.bootstrapSession({ username: 'RUNNER_401' });

    expect(store.getState().status).toBe('CONNECTED');
    expect(store.getState().user?.userId).toBe(replacementUser.userId);
    expect(store.getState().user?.friendCode).toBe('DSA-NEW401');
    expect(JSON.parse(storage.getItem(ONLINE_SESSION_STORAGE_KEY)!)).toEqual({
      token: 'fresh-guest-token',
      userId: replacementUser.userId,
    });
  });

  it('recovers original username and friendCode with preserved token after temporary outage', async () => {
    const storage = createMemoryStorage({
      [ONLINE_SESSION_STORAGE_KEY]: JSON.stringify(existingSession),
    });
    const originalUser = makeFakeUser();
    const fakeSock = makeFakeSocket();
    let outage = true;

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/auth/me')) {
        if (outage) {
          return new Response(
            JSON.stringify({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Restarting' } }),
            { status: 503, headers: { 'Content-Type': 'application/json' } },
          );
        }
        const headers = init?.headers as Record<string, string> | undefined;
        expect(headers?.Authorization).toBe(`Bearer ${existingSession.token}`);
        return new Response(JSON.stringify({ user: originalUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/friends')) {
        return new Response(
          JSON.stringify({
            friends: [],
            incomingRequests: [],
            outgoingRequests: [],
            roomInvitations: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected request during outage recovery: ${url}`);
    });

    const store = createOnlineStore({
      serverUrl: 'http://127.0.0.1:3001',
      storage,
      fetchImpl: fetchMock as unknown as typeof fetch,
      socketFactory: () => {
        setTimeout(() => {
          fakeSock.connected = true;
          fakeSock.trigger('connect');
        }, 0);
        return fakeSock as never;
      },
    });

    // 1. Outage attempt -> UNAVAILABLE, stored session intact, zero /api/auth/guest calls
    await store.bootstrapSession({ username: 'OTHER_NAME' });
    expect(store.getState().status).toBe('UNAVAILABLE');
    expect(JSON.parse(storage.getItem(ONLINE_SESSION_STORAGE_KEY)!)).toEqual(existingSession);

    // 2. Server recovers -> reuses preserved token and restores original identity
    outage = false;
    await store.bootstrapSession();
    expect(store.getState().status).toBe('CONNECTED');
    expect(store.getState().user).toEqual(originalUser);
    expect(store.getState().user?.username).toBe('PERSISTENT_ACE');
    expect(store.getState().user?.friendCode).toBe('DSA-KEEP99');
    expect(
      fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/api/auth/guest')),
    ).toHaveLength(0);
  });

  it('does not send duplicate /api/auth/guest requests when guest creation fails with HTTP 500', async () => {
    const storage = createMemoryStorage();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'DB error' } }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const store = createOnlineStore({
      serverUrl: 'http://127.0.0.1:3001',
      storage,
      fetchImpl: fetchMock as unknown as typeof fetch,
      socketFactory: () => makeFakeSocket() as never,
    });

    await store.bootstrapSession({ username: 'RUNNER_01' });

    expect(store.getState().status).toBe('UNAVAILABLE');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://127.0.0.1:3001/api/auth/guest');
  });
});
