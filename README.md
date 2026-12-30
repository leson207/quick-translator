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
  Defaults: Vietnamese, with English second.
- Drag the card by its top bar. Close it with `×`, `Esc`, or a click elsewhere.
- `Shift+Enter` adds a new line in the typing box.

### Whole pages

- The bar at the bottom right switches between translation and original, changes the
  language, and turns translation off (`×`).
- Text is translated as you scroll near it, including content that loads later.
- Code, fields you type in, icons and parts a site marks as "do not translate" are left alone.

## Install or update

1. Unzip. To update, delete the old `quick-translate` folder and put the new one in the same place.
2. Open `brave://extensions` and turn on **Developer mode**.
3. New install: **Load unpacked**, pick the folder. Update: press the reload button.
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

```
src/core/        translation logic, no page code (unit-tested)
  google.js      the only file that knows about Google
  translator.js  selections: cache, long texts, second-language rule
  batcher.js     pages: batching, pacing, retry
src/page/        whole-page translation
  dom.js         what gets translated, and what is left alone
  session.js     watches the page, applies and restores
  index.js       joins a session to its bar
src/background/  browser events: menu, shortcut, messages
src/ui/          card and page bar (views), overlay (floating behaviour)
src/popup/       toolbar popup, reuses the card
test/            run with: npm test   (Node 20+, nothing to install)
```

- Another provider: export `googleTranslate` and `googleTranslateBatch` look-alikes and use them
  in `src/background/index.js`. Also update `host_permissions`.
- Skip rules for page translation are at the top of `src/page/dom.js`.
