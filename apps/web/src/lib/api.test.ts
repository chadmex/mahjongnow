import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('room identity', () => {
  for (const blocked of [false, true]) {
    it(blocked ? 'retains the seat without storage' : 'replaces an expired token before parallel room requests', async () => {
      let token = 'expired';
      vi.stubGlobal('window', {
        location: { protocol: 'https:', host: 'test.local' },
        localStorage: {
          getItem: () => token,
          setItem: (_key: string, value: string) => {
            if (blocked) throw new Error('Storage blocked');
            token = value;
          },
        },
      });
      const header = 'x-mahjongnow-session';
      const requests: string[] = [];
      vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
        const session = url.endsWith('/session');
        requests.push(session ? 'bootstrap' : new Headers(init.headers).get(header) ?? 'missing');
        return new Response('{}', { headers: { [header]: 'seated' } });
      });
      const api = await import('./api');
      await Promise.all([api.fetchLiveRooms(), api.createRoom('solo'), api.fetchRoom('ABCDEF')]);
      expect(requests).toEqual(['bootstrap', 'seated', 'seated', 'seated']);
      expect(new URL(api.buildWsUrl('ABCDEF')).searchParams.get('wsToken')).toBe('seated');
    });
  }
});
