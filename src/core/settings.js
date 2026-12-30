const DEFAULTS = { target: 'vi', alternate: 'en' };

// target: the language you read. alternate: where text already in it goes.
export async function loadSettings(storage = chrome.storage.local) {
  const saved = await storage.get(['target', 'alternate', 'tl']);
  return {
    target: saved.target ?? saved.tl ?? DEFAULTS.target, // "tl" is the 1.x key
    alternate: saved.alternate ?? DEFAULTS.alternate,
  };
}

// async, so that a dead extension context rejects instead of throwing.
export const saveSettings = async (patch, storage = chrome.storage.local) => storage.set(patch);

// Which setting a manual language choice should update, if any.
export function rememberChoice(settings, picked, detected) {
  if (picked === detected) return {};
  return detected === settings.target ? { alternate: picked } : { target: picked };
}
