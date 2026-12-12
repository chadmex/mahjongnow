import { createHash } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildServer, SESSION_HEADER_NAME } from './server.js';
import { configuredSender, EmailCodes } from './emailAuth.js';

const email = 'player@example.com';
const delivered: string[] = [];
let server: Awaited<ReturnType<typeof buildServer>> | undefined;
let dir: string | undefined;

async function boot() {
  dir ??= mkdtempSync(join(tmpdir(), 'mj-email-'));
  server = await buildServer({
    sessionStoreOptions: { storePath: join(dir, 'profiles.json') },
    sendEmailCode: async (to, code) => {
      expect(to).toBe(email);
      delivered.push(code);
    },
  });
  return server;
}

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await server?.app.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
  server = undefined;
  dir = undefined;
  delivered.length = 0;
});

function post(path: string, token: string, code?: string, address = email) {
  return server!.app.inject({
    url: '/api/auth/' + path, method: 'POST',
    headers: { [SESSION_HEADER_NAME]: token }, payload: { email: address, code },
  });
}

it('registers a guest, rotates credentials, signs out and restores the same profile after restart', async () => {
  const { app, sessions, rooms } = await boot();
  const owner = sessions.create('June');
  const old = owner.token;
  const room = rooms.createRoom(owner, 'private');
  const sent = await post('code', old, undefined, ' Player@Example.com ');
  expect(sent.json()).toEqual({ ok: true });
  expect(delivered[0]).toMatch(/^[0-9]{6}$/);
  expect((await post('verify', sessions.create().token, delivered[0])).statusCode).toBe(400);
  const verified = await post('verify', old, delivered[0]);
  expect(verified.statusCode).toBe(200);
  const token = verified.headers[SESSION_HEADER_NAME] as string;
  expect(token).not.toBe(old);
  expect(sessions.getByToken(old)).toBeNull();
  expect((await post('verify', old, delivered[0])).statusCode).toBe(400);
  const profile = await app.inject({ url: '/api/session', headers: { [SESSION_HEADER_NAME]: token } });
  expect(profile.json()).toMatchObject({ guestId: owner.guestId, email, name: 'June' });
  expect(profile.headers['cache-control']).toContain('no-store');
  expect(JSON.stringify(rooms.getRoomState(room.roomCode, sessions.create()))).not.toContain(email);
  const logout = await post('logout', token);
  expect(logout.json().guestId).not.toBe(owner.guestId);
  expect(sessions.getByToken(token)).toBeNull();
  await app.close();
  const next = await boot();
  const fresh = next.sessions.create();
  await post('code', fresh.token);
  const login = await post('verify', fresh.token, delivered[1]);
  const restored = next.sessions.getByToken(login.headers[SESSION_HEADER_NAME] as string)!;
  expect(restored.name).toBe('June');
  expect(restored.balance).toBe(owner.balance);
  expect(next.rooms.getRoomState(room.roomCode, restored)?.viewerSeat).toBe(0);
});

it('rejects invalid email, missing credentials and disallowed browser origins', async () => {
  const { app, sessions } = await boot();
  expect((await post('code', 'unknown')).statusCode).toBe(401);
  expect((await post('code', sessions.create().token, undefined, 'bad@')).statusCode).toBe(400);
  const rejected = await app.inject({ url: '/api/session', headers: { origin: 'https://other.vercel.app' } });
  expect(rejected.statusCode).toBe(403);
  expect(delivered).toHaveLength(0);
});

it('limits retries, expires codes, replaces them on resend and prevents replay', async () => {
  vi.useFakeTimers();
  const codes = new EmailCodes(async (_, code) => { delivered.push(code); });
  const issue = () => codes.issue('browser', email, 'local');
  const verify = (code: string) => codes.consume('browser', email, code);
  expect(await issue()).toBe(true);
  expect(await issue()).toBe(false);
  const wrong = delivered[0] === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) expect(verify(wrong)).toBe(false);
  expect(verify(delivered[0]!)).toBe(false);
  vi.advanceTimersByTime(60001);
  await issue();
  vi.advanceTimersByTime(600001);
  expect(verify(delivered[1]!)).toBe(false);
  await issue();
  vi.advanceTimersByTime(60001);
  await issue();
  if (delivered[2] !== delivered[3]) expect(verify(delivered[2]!)).toBe(false);
  expect(verify(delivered[3]!)).toBe(true);
  expect(verify(delivered[3]!)).toBe(false);
});

it('invalidates a code when the delivery provider fails', async () => {
  const codes = new EmailCodes(async (_, code) => { delivered.push(code); throw new Error('provider'); });
  await expect(codes.issue('browser', email, 'local')).rejects.toThrow('Email delivery unavailable');
  expect(codes.consume('browser', email, delivered[0])).toBe(false);
});

it('keeps the original guest usable if account storage fails', async () => {
  const { sessions } = await boot();
  const guest = sessions.create();
  const token = guest.token;
  await post('code', token);
  vi.spyOn(sessions, 'flushToDisk').mockReturnValueOnce(false);
  expect((await post('verify', token, delivered[0])).statusCode).toBe(503);
  expect(sessions.getByToken(token)).toBe(guest);
  expect(sessions.emailFor(guest.guestId)).toBeNull();
});

it('revokes the previous signed-in browser after a successful login elsewhere', async () => {
  const { sessions } = await boot();
  const account = sessions.create();
  sessions.signInVerified(account, email);
  const original = account.token;
  const second = sessions.create();
  await post('code', second.token);
  const response = await post('verify', second.token, delivered[0]);
  expect(response.statusCode).toBe(200);
  expect(sessions.getByToken(original)).toBeNull();
  expect(sessions.getByToken(response.headers[SESSION_HEADER_NAME] as string)).toBe(account);
});

it('limits preview delivery to the configured inbox even on a direct API request', async () => {
  server = await buildServer({
    previewInboxHash: createHash('sha256').update(email).digest('hex'),
    sendEmailCode: async (_, code) => { delivered.push(code); },
  });
  const profile = (await server.app.inject({ url: '/api/session' })).json();
  expect(profile.emailPreview).toBe(true);
  expect((await post('code', profile.wsToken, undefined, 'other@example.com')).statusCode).toBe(403);
  expect(delivered).toHaveLength(0);
  expect((await post('code', profile.wsToken)).statusCode).toBe(200);
  expect(delivered).toHaveLength(1);
});

it('uses only the configured Brevo sender and reports failed sends', async () => {
  vi.stubEnv('MAHJONG_EMAIL_PROVIDER', 'brevo');
  vi.stubEnv('MAHJONG_EMAIL_FROM', 'sender@example.com');
  vi.stubEnv('BREVO_API_KEY', 'mock-key');
  const send = vi.fn().mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false });
  vi.stubGlobal('fetch', send);
  const deliver = configuredSender()!;
  await deliver(email, '012345');
  const [endpoint, request] = send.mock.calls[0]!;
  expect(endpoint).toBe('https://api.brevo.com/v3/smtp/email');
  expect(request.headers['api-key']).toBe('mock-key');
  expect(JSON.parse(request.body)).toMatchObject({
    sender: { name: 'MahjongNOW', email: 'sender@example.com' },
    to: [{ email }], textContent: expect.stringContaining('012345'),
  });
  await expect(deliver(email, '123456')).rejects.toThrow('Email delivery unavailable');
  expect(send).toHaveBeenCalledTimes(2);
});

it('does not fall back to Resend when Brevo is incomplete', () => {
  vi.stubEnv('MAHJONG_EMAIL_PROVIDER', 'brevo');
  vi.stubEnv('RESEND_API_KEY', 'unused');
  vi.stubEnv('MAHJONG_EMAIL_FROM', 'sender@example.com');
  vi.stubEnv('BREVO_API_KEY', '');
  expect(configuredSender()).toBeUndefined();
  vi.stubEnv('BREVO_API_KEY', 'mock');
  vi.stubEnv('MAHJONG_EMAIL_FROM', 'onboarding@resend.dev');
  expect(configuredSender()).toBeUndefined();
});
