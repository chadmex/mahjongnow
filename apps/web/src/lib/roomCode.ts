// Match the six-character alphabet used by generateRoomCode on the server.
export function extractRoomCode(raw: string): string | null {
  const input = raw.trim();
  const invite = /\/room\/([A-HJ-NP-Z2-9]{6})(?=$|[/?#\s])/i.exec(input);
  if (invite) return invite[1]!.toUpperCase();
  const code = input.replace(/[\s-]/g, '').toUpperCase();
  return /^[A-HJ-NP-Z2-9]{6}$/.test(code) ? code : null;
}
