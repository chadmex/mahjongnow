import { expect, it } from 'vitest';
import { extractRoomCode } from './roomCode';

it('accepts room codes and shared invites', () => {
  for (const input of [' abc-234 ', 'abc234', 'https://mahjongnow.vercel.app/room/ABC234?invite=1', 'Join me /room/abc234/']) {
    expect(extractRoomCode(input)).toBe('ABC234');
  }
});
it('rejects malformed links, ambiguous characters and incorrect lengths', () => {
  for (const input of ['', 'abc', 'ABC123', 'ABCIO0', 'abcd234', '/room/abc234567', 'a!bc234']) {
    expect(extractRoomCode(input)).toBeNull();
  }
});
