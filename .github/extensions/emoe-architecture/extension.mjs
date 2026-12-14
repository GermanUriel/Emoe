import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, joinSession } from '@github/copilot-sdk/extension';
import declaration from './extension.json' with { type: 'json' };

const moduleDirectory = path.dirname(fileURLToPath(import.meta.url));
const liveServers = new Map();
const documentPath = path.join(moduleDirectory, 'diagram.html');

function createServer() {
  return http.createServer(async (request, response) => {
    if (request.url === '/' || request.url === '/index.html') {
      try {
        const html = await fs.readFile(documentPath);
        response.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store'
        });
        response.end(html);
      } catch (error) {
        response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('No se pudo cargar el diagrama.');
      }
      return;
    }
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Not found');
  });
}

async function open({ instanceId }) {
  let server = liveServers.get(instanceId);
  if (!server) {
    server = createServer();
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    liveServers.set(instanceId, server);
  }
  const address = server.address();
  return `http://127.0.0.1:${address.port}/`;
}

const actionHandlers = {
  refresh: async () => ({ refreshed: true })
};

await joinSession({
  canvases: declaration.canvases.map(canvas => createCanvas({
    ...canvas,
    actions: canvas.actions?.map(action => ({
      ...action,
      handler: actionHandlers[action.name]
    })),
    open,
    onClose: async ({ instanceId }) => {
      const server = liveServers.get(instanceId);
      if (server) {
        liveServers.delete(instanceId);
        await new Promise(resolve => server.close(resolve));
      }
    }
  }))
});
