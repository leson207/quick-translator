// Reads the selection for the keyboard shortcut. (The context menu brings its own.)
// Resolves to null when the tab will not say, as with a PDF opened from disk.
export async function readSelection(tab: chrome.tabs.Tab | undefined): Promise<string | null> {
  if (tab?.id === undefined) return null;
  try {
    const frames = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: selectionInFrame,
    });
    return frames.map((frame) => frame.result?.trim()).find(Boolean)
      ?? (frames.some((frame) => frame.result === null) ? null : '');
  } catch {
    return null;
  }
}

// Injected into the page, so it must not use anything defined outside itself.
function selectionInFrame(): string | Promise<string | null> {
  if (document.contentType !== 'application/pdf') {
    const field = document.activeElement;
    if (field?.matches('input, textarea')) {
      const { type, value, selectionStart, selectionEnd } = field as HTMLInputElement;
      if (type === 'password') return ''; // never send passwords anywhere
      return value.slice(selectionStart ?? 0, selectionEnd ?? 0);
    }
    return String(getSelection());
  }

  // Chrome's PDF viewer answers this message with its selected text. This is not
  // a documented interface: without an answer, the popup opens with a hint.
  // The viewer's frame sits in a closed shadow root, which extensions may open.
  const roots: ParentNode[] = [document];
  for (const element of document.querySelectorAll('*')) {
    const shadow = element instanceof HTMLElement ? chrome.dom.openOrClosedShadowRoot(element) : null;
    if (shadow) roots.push(shadow);
  }
  const viewers = roots.flatMap((root) => [...root.querySelectorAll('iframe, embed')]);

  return new Promise((resolve) => {
    const finish = (text: string | null) => {
      removeEventListener('message', onMessage);
      clearTimeout(timer);
      resolve(text);
    };
    const onMessage = ({ origin, data }: MessageEvent<{ type?: string; selectedText: string } | null>) => {
      if (origin.startsWith('chrome-extension://') && data?.type === 'getSelectedTextReply') {
        finish(data.selectedText.replace(/\s+/g, ' ')); // PDF lines wrap mid-sentence
      }
    };
    const timer = setTimeout(finish, 600, null);
    addEventListener('message', onMessage);
    // A frame is reached through its window; the plugin element takes messages itself.
    for (const viewer of viewers) {
      const target = (viewer as Partial<HTMLIFrameElement>).contentWindow ?? (viewer as unknown as Window);
      target.postMessage({ type: 'getSelectedText' }, '*');
    }
  });
}
