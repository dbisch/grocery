// The Alexa side. Amazon closed its official list access in 2024, so this uses alexa-remote2, which
// talks to Amazon the way the Alexa phone app does. You sign in on Amazon's own page in your browser.
import { join } from 'node:path';
import { readJson, writeJson } from './files.js';

const DONE = '<body style="font:18px system-ui;display:grid;place-items:center;height:90vh;text-align:center"><div><h1>You\'re signed in</h1><p>You can close this tab and go back to the black window.</p></div>';

export async function openAlexa({ data, onReady, onSignIn, onChange, onError, make }) {
  const create = make || (await import('alexa-remote2').then(({ default: AlexaRemote }) => () => new AlexaRemote()));
  const file = join(data, 'alexa.json');
  let alexa = null;
  let run = 0;
  let live = false; // is Amazon telling us about changes as they happen?
  // Turns the library's callbacks into promises.
  const ask = (method, ...args) => new Promise((yes, no) => { alexa[method](...args, (err, out) => (err ? no(err) : yes(out))); });

  function connect() {
    const mine = ++run;
    alexa?.stop();
    try { alexa?.getAlexaCookie().stopProxyServer(); } catch { /* none open */ }
    live = false;
    const a = create();
    alexa = a;
    a.on('cookie', () => { if (a.cookieData?.refreshToken) writeJson(file, a.cookieData); });
    a.on('ws-connect', () => { live = true; if (mine === run) onChange(); });
    a.on('ws-disconnect', () => { live = false; });
    a.on('ws-todo-change', () => { if (mine === run) onChange(); });
    a.init({
      cookie: readJson(file), amazonPage: 'amazon.com', acceptLanguage: 'en-US', amazonPageProxyLanguage: 'en_US',
      deviceAppName: 'Grocery list', formerDataStorePath: join(data, 'device.json'), usePushConnection: true, notifications: false, bluetooth: false,
      proxyOnly: true, setupProxy: true, proxyOwnIp: '127.0.0.1', proxyListenBind: '127.0.0.1', proxyPort: 0, proxyCloseWindowHTML: DONE,
    }, (err) => {
      if (mine !== run) return;
      const url = err?.message.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];
      if (url) onSignIn(url); else if (err) onError(err); else onReady();
    });
  }

  setImmediate(connect); // after the caller has what we return
  return {
    connect,
    live: () => live,
    stop() {
      run++;
      alexa?.stop();
      try { alexa?.getAlexaCookie().stopProxyServer(); } catch { /* none open */ }
    },
    async lists() {
      const all = await ask('getListsV2');
      if (!Array.isArray(all)) throw new Error('Amazon sent no lists');
      return all.map((l) => ({ id: l.listId, type: l.listType, name: l.listName || '' }));
    },
    async items(list) {
      const all = await ask('getListItemsV2', list, { limit: 100 });
      if (!Array.isArray(all)) throw new Error('Amazon sent no items');
      return all.map((i) => ({ id: i.itemId, name: i.itemName, version: i.version, done: i.itemStatus !== 'ACTIVE', qty: Number(i.quantity?.value ?? i.quantity) || null }));
    },
    check: (list, item) => ask('updateListItem', list, item.id, { version: item.version, value: item.name, completed: true }),
    remove: (list, item) => ask('deleteListItem', list, item.id, { version: item.version }),
  };
}
