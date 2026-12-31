# Quick Translate

Translate selected text on web pages and PDFs, or a whole web page in place.

## Use

| Action | Result |
| --- | --- |
| Select, then `Alt+T` | Card with the translation |
| Select, right-click, then `T` | Same, through the menu |
| `Alt+T` with nothing selected, or the toolbar icon | Box to type or paste into |
| `Alt+P`, right-click > **Translate page / show original**, or the popup button | The page is translated where it is |
| Any of those again | Back to the original, and again to the translation |

- A single word also shows its pronunciation and dictionary meanings.
- Text already in your language is translated into your second language.
  Each choice is remembered when you change it in the card.
  Picking your second language as the main one swaps the two.
  Defaults: Vietnamese, with English second.
- Drag the card by its top bar. Close it with `×`, `Esc`, or a click elsewhere.
- `Shift+Enter` adds a new line in the typing box.

### Whole pages

- The bar at the bottom right switches between translation and original, changes the
  language, and turns translation off (`×`).
- Text is translated as you scroll near it, including content that loads later.
- Code, fields you type in, icons and parts a site marks as "do not translate" are left alone.

## Install or update

The `dist` folder is the whole extension. Everything else is only needed to change the code.
Git does not track `dist`: in a clone, create it first with `npm ci && npm run build`.

1. Unzip, or build as above.
2. Open `brave://extensions` and turn on **Developer mode**.
3. **Load unpacked**, pick the `dist` folder. After an update in the same place, press reload instead.
4. Refresh tabs that were already open.

Change the shortcuts at `brave://extensions/shortcuts`.

## Limits

- PDF files opened from disk: `Alt+T` cannot read the selection. Use the menu.
  Turn on **Allow access to file URLs** to get the card on the page instead of in the popup.
- Frames from other sites: use the menu.
- Reading a PDF selection for `Alt+T` relies on an undocumented feature of the built-in viewer.
- Page translation: a sentence split by a link or bold text is translated in pieces, so it
  can read less naturally than Chrome's. Text inside embedded frames and images is not translated.
- Translation uses unofficial Google endpoints, which can be rate-limited or change.
  When one is refused, the next is tried.

## Code

Written in strict TypeScript. `npm run build` turns `src/` and `static/` into `dist/`, with `tsc`
and no bundler. There are no runtime dependencies.

```
src/core/        translation logic, no page code (unit-tested)
  google.ts      the only file that knows about Google
  translator.ts  selections: cache, long texts, second-language rule
  batcher.ts     pages: batching, pacing, retry
  types.ts       the data passed between provider, translator and UI
  messages.ts    every message to the background, with its reply
src/page/        whole-page translation
  dom.ts         what gets translated, and what is left alone
  session.ts     watches the page, applies and restores
  index.ts       joins a session to its bar
src/background/  browser events: menu, shortcut, messages
src/ui/          card and page bar (views), overlay (floating behaviour)
src/popup/       toolbar popup, reuses the card
static/          manifest and icons, copied as they are
scripts/         prepares dist/ before the compiler runs
test/            unit tests
```

### Develop

You need Node 22 or newer:

```
npm ci             once
npm run build      rebuild dist/ from scratch
npm run watch      build, then recompile .ts files on every save
npm test           type-check and run the unit tests
```

Then press the reload button on the extension. Don't edit `dist/`: the next build replaces it.
HTML, CSS and manifest changes need `npm run build`; `watch` does not pick them up.

- Imports use `.js` paths (`./text.js` for `text.ts`). Switching to `.ts` paths makes the compiler
  add a helper that is missing inside pages, where `background/present.ts` runs its `import()`.
- A new message: add it to `Requests` in `src/core/messages.ts`; the build then asks for its handler.
- Another provider: export `googleTranslate` and `googleTranslateBatch` look-alikes and use them
  in `src/background/index.ts`. Also update `host_permissions`.
- Skip rules for page translation are at the top of `src/page/dom.ts`.
