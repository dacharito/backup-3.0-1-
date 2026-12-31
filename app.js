// Plesk Passenger entry point for the Next.js production application.
// Run `npm run build` before starting this process.
const { createServer } = require('http');
const next = require('next');

const port = Number.parseInt(process.env.PORT || '3000', 10);
const hostname = '0.0.0.0';
const app = next({ dev: false, hostname, port });
const handle = app.getRequestHandler();

app.prepare()
  .then(() => {
    createServer((req, res) => handle(req, res))
      .listen(port, hostname, () => {
        console.log(`Next.js ready on ${hostname}:${port}`);
      });
  })
  .catch((error) => {
    console.error('Failed to start Next.js:', error);
    process.exit(1);
  });
