import { createServer } from 'vite';
import { createHandler } from './server.mjs';

const handle = createHandler();
const vite = await createServer({
  server: {
    host: '127.0.0.1',
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.flowdesk/**', '**/sessions.json', '**/sessions.json.tmp'] },
  },
  plugins: [{
    name: 'flowdesk-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url === '/api/state') void handle(req, res);
        else next();
      });
    },
  }],
});
await vite.listen();
vite.printUrls();
