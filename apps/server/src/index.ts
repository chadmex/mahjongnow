import { buildServer } from './server.js';

const PORT = Number(process.env.PORT ?? 3001);
// Bind 0.0.0.0 on cloud hosts (Render/Railway/Fly set PORT), 127.0.0.1 locally
const HOST = process.env.HOST ?? (process.env.PORT ? '0.0.0.0' : '127.0.0.1');

async function main() {
  const { app } = await buildServer();
  await app.listen({ port: PORT, host: HOST });
  console.log(`MahjongNOW server listening on http://${HOST}:${PORT}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
