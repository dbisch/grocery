# The Bisschops List 2.0

A shared grocery list for two phones. Each store has its own list, sorted in the order you walk it. It opens and works with no signal, and catches up when signal returns.

It's a plain web app: no build step, no accounts, no monthly cost. It needs iOS 17.5 or later.

## Turn on live sync

Do this once, on a computer. It takes about 10 minutes and doesn't need a credit card.

1. **Create a Firebase project.** Go to [console.firebase.google.com](https://console.firebase.google.com), choose **Create a project**, name it, and turn Google Analytics off. Copy the **Project ID** shown under the name (it looks like `our-groceries-4f2a1`).
2. **Get the tools.** Install [Node.js](https://nodejs.org) version 22 or newer. Then download this repository (**Code → Download ZIP**) and unzip it.
3. **Publish it.** Open a terminal in the unzipped folder (on Windows, type `cmd` in the folder's address bar and press Enter; PowerShell often blocks these commands). Run these one at a time, using your own Project ID:

   ```
   npx firebase-tools@latest login
   npx firebase-tools@latest apps:create web groceries --project YOUR-PROJECT-ID
   npx firebase-tools@latest deploy --project YOUR-PROJECT-ID
   ```

   The last command creates the database, sets its access rules and publishes the app. It ends with your address: `https://YOUR-PROJECT-ID.web.app`. There are no keys to copy; the app reads its settings from Firebase Hosting.

   If the deploy stops with a Firestore error, open **Firestore Database** in the Firebase console, choose **Create database** (production mode), and run the deploy command again.

4. **On each iPhone,** open that address in Safari, then **Share → Add to Home Screen**. Always use the Home Screen icon: it keeps its own copy of the list, separate from Safari's.
5. **Link the phones.** On the first: **Menu → Live sync → Start a household**. On the second: **Menu → Live sync**, enter the code, **Join**.

A green dot on the menu button means both phones are up to date. Yellow means offline or connecting; nothing is lost.

To publish a later version, download the repository again and run the deploy command in the new folder. Phones switch to it by themselves within a few seconds of opening the app. The version is at the bottom of the menu, and the deploy prints the same one (`app version ...`).

### Who can see the list

Anyone with the household code (and passcode, if you set one) can read and change it. There are no accounts behind it, so don't put anything private in notes. The code is never stored in this repository.

## Add things with Alexa

Say "Alexa, add milk to the shopping list" and milk shows up in the app a few seconds later, then gets checked off in Alexa. This needs live sync, and a Windows PC at home that's on at least part of the day. While the PC is asleep, items wait on Alexa's list.

1. Download this repository onto that PC (**Code → Download ZIP**) and extract it. It needs [Node.js](https://nodejs.org) 22.19 or newer, the same as publishing does.
2. In the extracted folder, type `cmd` in the address bar, press Enter, and run:

   ```
   node bridge/setup.js
   ```

3. Answer its questions, and sign in to Amazon when your browser opens. It ends with a live test.

After that it starts by itself with Windows. You can delete the folder you downloaded.

- New items go to your first store, unless you already have them on another store's list or usually buy them there. "Add eggs **from Costco**" picks the store. So does an Alexa list named after a store: "add eggs to my Costco list".
- Asking for something twice doesn't double it. Saying an amount does count: "add two avocados".
- **It isn't approved by Amazon.** Amazon closed its official list access in 2024, so this works the way the Alexa phone app does, through [alexa-remote2](https://github.com/Apollon77/alexa-remote). Amazon could break it at any time. If that happens, items stay on Alexa's list.
- **Know what it can reach.** You sign in on Amazon's page, relayed through the bridge on your PC. The password isn't saved, but the resulting sign-in is, unencrypted, in `%LOCALAPPDATA%\GroceryAlexa`. It covers your Amazon account, not just the list, so anyone (or any malware) using that Windows account could use it. To end it, remove the bridge and deregister "Grocery list" under your Amazon account's devices.
- Something off? Look at `%LOCALAPPDATA%\GroceryAlexa\data\bridge.log`, or run the setup again. To remove it, run `node bridge/setup.js remove`.

## Without live sync

- **Menu → Share list link** puts the current list inside a link. Opening it on the other phone merges the two lists. Sending the same link twice does no harm.
- Links open in Safari, not in the Home Screen app. To merge into the app, copy the link and use **Menu → Paste a list**.
- **Menu → Backup and restore** saves everything to a file.

## Good to know

- **It opens on your list.** Switch stores at the top. The colour tells you which one you're on.
- **Tap a row to check it off.** It's crossed out and moves to the bottom, where it stays until you tap **×** or **Clear**. Anything unchecked stays put. The screen stays on while you're checking things off.
- **Add an item** is always at the bottom of the screen. It finds what you already have, fixes typos and works out where new things belong. Type several at once: `milk x2, 5 lb potatoes, taco shells (hard)`.
- **•••** on a row changes its amount, note, zone or store. Swiping the row left also moves it or takes it off.
- **+ List** makes a quick list for one stop, like the local store for what you missed. It can take along what's left on another list. **Finish list** puts it away, and anything you didn't get goes back.
- **Menu → Sounds** adds a soft tick when you check something off. It's off to start with.
- **Menu → Paste a list** takes a list straight from Notes. A store name on its own line switches lists.
- **Menu → All items** is everything the app knows. Add something new there without putting it on the list, or open an item and move it to another store for good.
- Items find their zone by keyword. Correct one once and it's remembered. To teach a whole zone, use **Menu → Stores and walking order** and tap it.
- Anything bought three times joins the usuals by itself. Turn that off per item with **One of our usuals**.
- **Clear** is what records a purchase date, so tap it at the end of a trip.

## For developers

| File | What it does |
| --- | --- |
| `public/core.js` | All list logic: merging, zones, parsing, share links. No DOM or network. |
| `public/seed.js` | Starting stores, zones, keywords and usuals. |
| `public/sync.js` | Firestore sync. |
| `public/app.js` | Screens and taps. |
| `public/motion.js` | How things move, and sounds. |
| `public/words.js`, `public/lexicon.js` | Comparing names, typos, and which kind of thing goes in which zone. |
| `public/look.js`, `public/icons.js` | Each zone's colour and icon. |
| `firestore.rules` | Database access rules. |
| `bridge/` | The Alexa bridge that runs on a home PC. |

```
npm start          # try it at http://localhost:5173
npm test           # list logic
npm run test:ui    # browser tests (needs Playwright)
npm run test:sync  # two phones on the Firestore emulator (needs Playwright, firebase-tools, Java)
npm run test:bridge  # the Alexa bridge against a stand-in for Amazon (needs the same)
```

`public/vendor/firestore.js` is the Firebase JS SDK 13.5.1 (Apache 2.0), bundled with esbuild from the exports `sync.js` uses. To host somewhere other than Firebase Hosting, paste your web config into `public/config.js`.

Icons are from [Lucide](https://lucide.dev) (ISC). The typeface is [Host Grotesk](https://github.com/Element-Type/HostGrotesk) (SIL Open Font License).
