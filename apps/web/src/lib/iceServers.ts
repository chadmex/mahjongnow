import { fetchIceServers } from './api';

export const FALLBACK_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

let cachedServers: RTCIceServer[] | null = null;
let cachedAt = 0;
let inflight: Promise<RTCIceServer[]> | null = null;

/**
 * Loads STUN + optional configured TURN servers from /api/ice-servers (cached 10 minutes),
 * falling back cleanly to verified Google + Cloudflare STUN servers.
 */
export async function getIceServers(): Promise<RTCIceServer[]> {
  const now = Date.now();
  if (cachedServers && now - cachedAt < 10 * 60 * 1000) {
    return cachedServers;
  }
  if (inflight) return inflight;

  inflight = fetchIceServers()
    .then((servers) => {
      if (Array.isArray(servers) && servers.length > 0) {
        cachedServers = servers;
        cachedAt = Date.now();
        return servers;
      }
      return FALLBACK_ICE_SERVERS;
    })
    .catch(() => FALLBACK_ICE_SERVERS)
    .finally(() => {
      inflight = null;
    });

  return inflight;
}

export function getIceServersSync(): RTCIceServer[] {
  return cachedServers ?? FALLBACK_ICE_SERVERS;
}
