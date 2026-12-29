import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { GameServer } from './src/server/gameServer.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isBundled = path.basename(__filename) === 'server.mjs';
const isProd = process.env.NODE_ENV === 'production' || isBundled;

interface AliveWebSocket extends WebSocket {
  isAlive?: boolean;
}

async function bootstrap() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());

  // Allow cross-origin REST checks if frontend is hosted separately from backend
  app.use('/api', (_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
    next();
  });

  const server = http.createServer(app);
  const gameServer = new GameServer();
  gameServer.start();

  // REST API for public active room browser
  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: gameServer.getPublicRooms() });
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, mode: isProd ? 'production' : 'development', ws: '/ws' });
  });

  // WebSocket server on /ws sharing the HTTP port
  const wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (ws: AliveWebSocket) => {
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });
    gameServer.handleConnection(ws);
  });

  // Periodic ping/pong heartbeat so cloud proxies (Render/Railway/Fly/Cloud Run) keep WS open
  const heartbeat = setInterval(() => {
    wss.clients.forEach((client) => {
      const sock = client as AliveWebSocket;
      if (sock.isAlive === false) {
        sock.terminate();
        return;
      }
      sock.isAlive = false;
      sock.ping();
    });
  }, 25_000);

  wss.on('close', () => {
    clearInterval(heartbeat);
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
    const distDir = isBundled ? path.resolve(__dirname, '.') : path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Gaspol Party server running (${isProd ? 'prod' : 'dev'}) on port ${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
