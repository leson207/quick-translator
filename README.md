# Quick Translator

Select text, right-click, choose **Translate "…"**. Works on web pages and PDFs.

## Install in Brave

1. Unzip to a folder you will keep (Brave loads the extension from there).
2. Open `brave://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `quick-translate` folder.
4. Refresh any tabs that were already open.
5. Turn off the Google Translate extension if you don't want two menu entries.

## Behaviour

- Web page: the card appears next to the selection.
- PDF: the card appears at the top right, because the page cannot see where the selection is.
- Close it with `×`, `Esc`, or a click elsewhere.
- Pick the target language in the card. It is remembered. The default is Vietnamese.
- Toolbar icon: type or paste text and press Enter.
- Local PDF files: works without extra permission, using the toolbar popup.
  Enable **Allow access to file URLs** in the extension's details to get the in-page card.

## Files

| File | Role |
| --- | --- |
| `background.js` | Menu entry, shows the card, calls Google Translate |
| `card.js` | The card UI, shared by pages and the popup |
| `popup.html`, `popup.js` | Toolbar popup |

It uses the unofficial `translate.googleapis.com` endpoint (no API key). Google can
rate-limit or change it.
