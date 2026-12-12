import path from 'node:path';
import { buildServer } from './server.js';

const PORT = Number(process.env.PORT ?? 3001);
// Bind 0.0.0.0 on cloud hosts (Render/Railway/Fly set PORT), 127.0.0.1 locally
const HOST = process.env.HOST ?? (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
const PROFILE_STORE_PATH =
  process.env.PROFILE_STORE_PATH?.trim() ||
  path.resolve(process.cwd(), 'data', 'mahjongnow-profiles.json');

async function main() {
  const { app } = await buildServer({
    sessionStoreOptions: {
      storePath: PROFILE_STORE_PATH,
    },
  });
  const shutdown = () => {
    void app.close().catch((err) => {
      console.error(err);
      process.exitCode = 1;
    });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  await app.listen({ port: PORT, host: HOST });
  console.log(`MahjongNOW server listening on http://${HOST}:${PORT}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
