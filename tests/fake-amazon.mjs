// A stand-in for the parts of Amazon the bridge uses, so the real Alexa library can be tested without an account.
// Loaded with `node --import` it reroutes calls to Amazon (and to Firebase's servers) to this computer.
import http from 'node:http';
import http2 from 'node:http2';
import https from 'node:https';

const PORT = 5391;
const PUSH = 5392;

export function reroute() {
  const real = https.request;
  https.request = (options, ...rest) => {
    const host = String(options?.hostname || options?.host || '').replace(/:\d+$/, '');
    if (!/(^|\.)(amazon|amazonalexa)\.com$/.test(host)) return real(options, ...rest);
    const { agent, port, protocol, hostname, servername, ...keep } = options;
    const headers = Object.fromEntries(Object.entries(options.headers || {}).filter(([k, v]) => v !== undefined && k.toLowerCase() !== 'host'));
    return http.request({ ...keep, host: '127.0.0.1', port: PORT, headers: { ...headers, 'x-real-host': host } }, ...rest);
  };
  http2.connect = ((was) => (url, ...rest) => was(/amazon\.com/.test(String(url)) ? `http://127.0.0.1:${PUSH}` : url, ...rest))(http2.connect);
  const web = globalThis.fetch;
  globalThis.fetch = (url, init) => {
    if (String(url) === 'https://demo-grocery.web.app/__/firebase/init.json') return Promise.resolve(Response.json({ projectId: 'demo-grocery', apiKey: 'fake' }));
    if (/^https:\/\/[^/]+\.web\.app\//.test(url)) return Promise.resolve(new Response('no such site', { status: 404 }));
    return web(String(url).replace('https://firestore.googleapis.com', 'http://127.0.0.1:8080'), init);
  };
}
if (process.env.FAKE_AMAZON) reroute();

export async function startFakeAmazon() {
  const lists = [{ listId: 'L=shop', listType: 'SHOP' }, { listId: 'L=todo', listType: 'TODO' }, { listId: 'L=costco', listType: 'CUSTOM', listName: 'Costco' }];
  const items = [];
  const calls = [];
  const streams = new Set();
  let session = 0;
  let n = 0;
  const tell = (i, eventName) => {
    const resourceMetadata = JSON.stringify({ command: 'PUSH_LIST_ITEM_CHANGE', payload: JSON.stringify({ destinationUserId: 'A1', listId: i.listId, eventName, version: i.version, listItemId: i.itemId }) });
    for (const s of streams) s.write(`Content-Type: application/json\r\n\r\n${JSON.stringify({ directive: { payload: { renderingUpdates: [{ resourceMetadata }] } } })}\r\n------x\r\n`);
  };
  const say = (itemName, listId = 'L=shop') => { const i = { itemId: `item-${++n}`, listId, itemName, itemType: 'KEYWORD', itemStatus: 'ACTIVE', version: 1, createAt: Date.now(), updateAt: Date.now() }; items.push(i); tell(i, 'itemCreated'); return i; };

  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const host = req.headers['x-real-host'];
    const { pathname: path, searchParams: q } = new URL(req.url, 'http://x');
    calls.push(`${req.method} ${host}${path}`);
    const json = (o, status = 200, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(o)); };
    const signedIn = (req.headers.cookie || '').includes(`at-main=token${session}`);

    if (path === '/ap/signin' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'session-id=11; Domain=.amazon.com; Path=/; Secure' });
      return res.end(`<html lang="${q.get('language')}"><form method="post" action="https://www.amazon.com/ap/signin"><input name="email"><input name="password" type="password"><button>Sign in</button></form></html>`);
    }
    if (path === '/ap/signin') {
      const f = new URLSearchParams(body);
      if (f.get('password') !== 'right') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('Wrong password'); }
      session++;
      res.writeHead(302, { location: `https://www.amazon.com/ap/maplanding?openid.assoc_handle=x&openid.oa2.authorization_code=CODE${session}&openid.mode=id_res`, 'set-cookie': `at-main=token${session}; Domain=.amazon.com; Path=/; Secure` });
      return res.end();
    }
    if (path === '/auth/register') return json({ response: { success: { tokens: { bearer: { access_token: `A${session}`, refresh_token: `R${session}`, expires_in: '3600' }, mac_dms: { device_private_key: 'k', adp_token: 't' }, website_cookies: [] } } } });
    if (path === '/auth/token') return body.includes(`R${session}`) ? json({ access_token: `A${session}`, token_type: 'bearer', expires_in: 3600 }) : json({ error: 'invalid_grant' }, 400);
    if (path === '/ap/exchangetoken/cookies') return json({ response: { tokens: { cookies: { '.amazon.com': [{ Name: 'session-id', Value: '11' }, { Name: 'at-main', Value: `token${session}` }] } } } });
    if (path === '/api/users/me') return json({ marketPlaceDomainName: 'www.amazon.com' });
    if (path === '/api/language') return json({}, 200, { 'set-cookie': 'csrf=4321; Domain=.amazon.com; Path=/' });
    if (path === '/v1/devices/@self/capabilities') { res.writeHead(204); return res.end(); }
    if (path === '/api/customer-status') return signedIn ? json({ ok: true }) : json({}, 401);
    if (path === '/api/endpoints') return json({ websiteApiUrl: 'https://alexa.amazon.com' });

    if (path.startsWith('/alexashoppinglists/')) {
      if (!signedIn || host !== 'www.amazon.com') return json({}, 401);
      const [, id, what, item] = path.slice('/alexashoppinglists/api/v2/lists'.length).split('/').map(decodeURIComponent);
      if (id === 'fetch') return json({ listInfoList: lists });
      if (what === 'items' && item === 'fetch') return json({ itemInfoList: items.filter((i) => i.listId === id).slice(0, Number(q.get('limit'))) });
      const it = items.find((i) => i.itemId === item);
      if (!it || String(it.version) !== q.get('version')) return json({ message: 'version mismatch' }, 409);
      if (req.method === 'DELETE') { items.splice(items.indexOf(it), 1); tell(it, 'itemDeleted'); return json({}); }
      for (const { type, value } of JSON.parse(body).itemAttributesToUpdate) it[type] = value;
      it.version++;
      tell(it, 'itemUpdated');
      return json({ itemInfoList: [it] });
    }
    return json({});
  }).listen(PORT, '127.0.0.1');

  const push = http2.createServer().listen(PUSH, '127.0.0.1');
  push.on('stream', (s) => {
    s.on('error', () => {}).on('close', () => streams.delete(s));
    s.respond({ ':status': 200, 'content-type': 'multipart/related; boundary=------x' });
    s.write('------x\r\n');
    streams.add(s);
  });
  await new Promise((r) => { push.on('listening', r); });
  return { say, items, calls, streams, open: () => items.filter((i) => i.itemStatus === 'ACTIVE' && i.listId !== 'L=todo').map((i) => i.itemName), endSession: () => { session += 100; }, stop() { server.closeAllConnections(); server.close(); for (const s of streams) s.destroy(); push.close(); } };
}
