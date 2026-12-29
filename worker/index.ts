import { GameServer, type SocketLike } from '../src/server/gameServer.ts';

interface CFWebSocket extends SocketLike {
  accept(): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: string, listener: (event: unknown) => void): void;
}

interface DurableObjectId {
  toString(): string;
}

interface DurableObjectStub {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

interface DurableObjectNamespace {
  idFromName(name: string): DurableObjectId;
  get(id: DurableObjectId): DurableObjectStub;
}

interface AssetsFetcher {
  fetch(request: Request): Promise<Response>;
}

interface Env {
  GAME_LOBBY: DurableObjectNamespace;
  ASSETS: AssetsFetcher;
}

declare const WebSocketPair: {
  new (): { 0: CFWebSocket; 1: CFWebSocket };
};

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
    },
  });
}

// Single authoritative Durable Object hosting active rooms & 30Hz physics loop on Cloudflare Free Tier
export class GameLobbyDO {
  private gameServer = new GameServer();
  private activeSockets = new Set<CFWebSocket>();

  // ctx/env kept minimal so worker builds cleanly without extra @cloudflare/workers-types dep
  constructor(_ctx: unknown, _env: Env) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === '/api/health') {
      return jsonResponse({
        ok: true,
        runtime: 'cloudflare-durable-object',
        ws: '/ws',
        activeSockets: this.activeSockets.size,
      });
    }

    if (url.pathname === '/api/rooms') {
      return jsonResponse({ rooms: this.gameServer.getPublicRooms() });
    }

    if (url.pathname === '/ws') {
      const upgrade = request.headers.get('Upgrade');
      if (!upgrade || upgrade.toLowerCase() !== 'websocket') {
        return new Response('Expected WebSocket upgrade', { status: 426 });
      }

      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      server.accept();

      // Track socket & start 30Hz simulation loop only while players are active
      this.activeSockets.add(server);
      this.gameServer.start();

      // Wrapper ensures readyState reports OPEN cleanly across Cloudflare's WebSocket runtime
      let open = true;
      const socketAdapter: SocketLike = {
        get readyState() {
          return open ? 1 : 3;
        },
        send(data: string) {
          if (open) {
            server.send(data);
          }
        },
      };

      const cleanup = () => {
        if (!open) return;
        open = false;
        this.activeSockets.delete(server);
        this.gameServer.handleSocketClose(socketAdapter);
        if (this.activeSockets.size === 0 && !this.gameServer.hasActiveRooms()) {
          this.gameServer.stop();
        }
      };

      server.addEventListener('message', (event: unknown) => {
        const msgEvent = event as { data?: unknown };
        const raw = typeof msgEvent.data === 'string' ? msgEvent.data : String(msgEvent.data ?? '');
        this.gameServer.handleRawMessage(socketAdapter, raw);
      });

      server.addEventListener('close', cleanup);
      server.addEventListener('error', cleanup);

      return new Response(null, {
        status: 101,
        webSocket: client,
      } as ResponseInit & { webSocket: CFWebSocket });
    }

    return new Response('Not found', { status: 404 });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Route WebSocket and API calls to the shared Durable Object lobby
    if (url.pathname === '/ws' || url.pathname === '/api/rooms' || url.pathname === '/api/health') {
      const id = env.GAME_LOBBY.idFromName('global-lobby');
      const stub = env.GAME_LOBBY.get(id);
      return stub.fetch(request);
    }

    // Serve Vite built static SPA directly from Cloudflare Workers Static Assets
    return env.ASSETS.fetch(request);
  },
};
