import { createServer, request } from 'node:http';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

export const [output, mode = 'matrix', engine = 'chromium', size = '10000', selection = 'both'] =
  process.argv.slice(2);
if (!['measured', 'full', 'both'].includes(selection)) throw Error('Unknown renderer');
if (!['chromium', 'webkit', 'firefox'].includes(engine)) throw Error('Unknown browser');
export const listen = mode === 'access' && process.env.LISTEN === '1';
const root = resolve(output);
const require = createRequire(join(root, 'package.json'));
const playwright = process.env.BROWSER_PACKAGE
  ? require(resolve(process.env.BROWSER_PACKAGE))
  : require('playwright');
const { createLongThreadFixture } = await import(pathToFileURL(join(root, 'contract/dist/index.js')));
export const count = Number(size);
export const fixture = (journey) =>
  createLongThreadFixture({ seed: 1, historyCount: count, responseBytes: 6400, journey });
export const axe = require.resolve('axe-core/axe.min.js');
export const frames = (p, n = 8) =>
  p.evaluate(async (n) => {
    await document.fonts.ready;
    for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame);
  }, n);
export const scroller = (p) => p.locator('chat .chat-scroll');
export const row = (p, id) => p.locator('chat-message[data-message-id="' + id + '"]');
export const gap = (p) => scroller(p).evaluate((s) => s.scrollHeight - s.clientHeight - s.scrollTop);
export const step = async (p, id, focus = false) => {
  assert.equal(await p.evaluate(([id, f]) => benchHost.jump(id, f), [id, focus]), 'scrolled');
  await frames(p);
  assert.ok(await visible(row(p, id)), id + ' not visible');
};
export const visible = (el) =>
  el.evaluate((e) => {
    const r = e.getBoundingClientRect(),
      s = e.closest('.chat-scroll').getBoundingClientRect();
    return r.bottom > s.top && r.top < s.bottom && r.height > 0;
  });
export async function load(p, history) {
  const start = await p.evaluate((messages) => benchHost.loadMatrixHistory(messages), history);
  await frames(p);
  assert.equal(start.count, history.length);
  return start.mounted;
}
export async function run(test) {
  let stream;
  const server = createServer((req, res) => {
    const path = req.url.split('?')[0];
    if (path === '/favicon.ico') return res.writeHead(204).end();
    if (path === '/events' && req.headers.referer?.startsWith(origin + '/') && !stream) {
      stream = res;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.flushHeaders();
      return;
    }
    if (
      mode === 'live' &&
      path.startsWith('/api/') &&
      (req.headers.origin === origin ||
        (!req.headers.origin && req.headers.referer?.startsWith(origin + '/')))
    ) {
      const proxy = request(
        {
          hostname: '127.0.0.1',
          port: 20247,
          path: req.url.slice(4),
          method: req.method,
          headers: {
            'content-type': req.headers['content-type'] || 'application/json',
            accept: req.headers.accept,
          },
        },
        (response) => {
          res.writeHead(response.statusCode, response.headers);
          response.pipe(res);
        }
      );
      proxy.on('error', () => res.writeHead(502).end());
      req.pipe(proxy);
      return;
    }
    const file = path === '/' ? 'index.html' : path.slice(1);
    if (!/^[a-zA-Z0-9_.-]+\.(js|html|css)$/.test(file)) return res.writeHead(404).end();
    try {
      const body = readFileSync(join(root, 'dist', file));
      res
        .writeHead(200, {
          'content-type': { js: 'text/javascript', css: 'text/css', html: 'text/html' }[
            file.split('.').at(-1)
          ],
        })
        .end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  const browser = await playwright[engine].launch({ headless: !listen });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  console.log(
    JSON.stringify({
      sdk: require('./inputs.json').sdk,
      angular: require('./inputs.json').packages['@threadplane/angular'].sha256,
      engine,
      version: browser.version(),
      mode,
      count,
    })
  );
  try {
    for (const renderer of selection === 'both' ? ['measured', 'full'] : [selection]) {
      const open = async (query = '') => {
        stream = undefined;
        const p = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
        const errors = [];
        p.on('pageerror', (e) => errors.push(e.message));
        p.on('console', (m) => {
          if (m.type() === 'error') errors.push(m.text().slice(0, 250));
        });
        p.on('close', () => {
          if (errors.length) console.error('Browser errors', errors.slice(0, 5));
        });
        p.setDefaultTimeout(30000);
        await p.goto(origin + '/?renderer=' + renderer + query);
        await p.waitForFunction(() => window.benchHost || window.benchSetupError);
        assert.equal(await p.evaluate(() => window.benchSetupError), undefined);
        const start = async () => {
          await p.evaluate(() => {
            window.done = benchHost.connectMatrixReplay('/events');
          });
          const until = Date.now() + 15000;
          while (!stream && Date.now() < until) await new Promise((r) => setTimeout(r, 10));
          assert.ok(stream, 'No SSE request');
        };
        const send = (events, final = false) => {
          // Write each gated batch together. No trailing events are available
          // to flush a partial delivery while we wait for the checkpoint.
          stream.write(events.map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join(''));
          if (final) stream.end();
        };
        const close = async () => {
          await p.evaluate(() => benchHost.disposeMatrix());
          await p.close();
          assert.deepEqual(errors, []);
        };
        return { p, start, send, close, origin };
      };
      await test(renderer, open);
    }
  } finally {
    server.close();
    server.closeAllConnections();
    await browser.close();
  }
}
