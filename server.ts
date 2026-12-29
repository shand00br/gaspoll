import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { GameServer } from './src/server/gameServer.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function bootstrap() {
  const app = express();
  app.use(express.json());

  const server = http.createServer(app);
  const gameServer = new GameServer();
  gameServer.start();

  // REST API for public active room browser
  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: gameServer.getPublicRooms() });
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // WebSocket server on /ws sharing port 3000
  const wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (ws) => {
    gameServer.handleConnection(ws);
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, '.');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Gaspol Party server running at http://localhost:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
