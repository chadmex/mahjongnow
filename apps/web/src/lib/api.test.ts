import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.useRealTimers();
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

it('offers local practice while waking, then ignores a late session after switching', async () => {
  vi.useFakeTimers();
  let finish!: (response: Response) => void;
  const request = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
  vi.stubGlobal('fetch', request);
  const { waitForSoloSession } = await import('./api');
  const attempt = new AbortController();
  const slow = vi.fn();
  const ready = waitForSoloSession(attempt.signal, slow);
  await vi.advanceTimersByTimeAsync(1199);
  expect(slow).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(slow).toHaveBeenCalledOnce();
  attempt.abort();
  finish(new Response('{}'));
  expect(await ready).toBe(false);
  expect(await waitForSoloSession(new AbortController().signal, slow)).toBe(true);
  await vi.advanceTimersByTimeAsync(1500);
  expect(slow).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledOnce();
});

it('recovers the same seat on reload in a tab without persistent storage', async () => {
  let saved = '';
  vi.stubGlobal('window', {
    get localStorage() { throw new Error('blocked'); },
    sessionStorage: {
      setItem: (_key: string, value: string) => { saved = value; },
      getItem: () => saved,
    },
  });
  vi.stubGlobal('fetch', async () => new Response('{}', { headers: { 'x-mahjongnow-session': 'same-tab' } }));
  await (await import('./api')).fetchSession();
  vi.resetModules();
  expect((await import('./api')).getCrossOriginSessionToken()).toBe('same-tab');
});
