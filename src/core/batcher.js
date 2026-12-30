// Collects single translation requests into batches, sends a few at a time and
// remembers every answer. A failed batch stays queued until retry().

export function createBatcher(send, {
  maxChars = 4000, maxItems = 24, concurrency = 2, spacing = 150, delay = 40,
  cacheSize = 5000, onStatus = () => {},
} = {}) {
  const cache = new Map(); // text -> promise of its translation
  let queue = []; // { text, resolve }
  let active = 0;
  let proven = false; // only one request at a time until one has succeeded
  let error = '';
  let timer = null;
  let lastStart = 0;
  let stopped = false;

  const report = () => onStatus({ busy: active > 0 || (!error && queue.length > 0), error });

  function takeBatch() {
    let count = 0;
    let chars = 0;
    while (count < queue.length && count < maxItems
      && (count === 0 || chars + queue[count].text.length <= maxChars)) {
      chars += queue[count++].text.length;
    }
    return queue.splice(0, count);
  }

  const schedule = (ms) => { timer ??= setTimeout(pump, ms); };

  function pump() {
    clearTimeout(timer);
    timer = null;
    if (stopped || error || !queue.length || active >= (proven ? concurrency : 1)) return;
    const wait = lastStart + spacing - Date.now();
    if (wait > 0) {
      schedule(wait);
      return;
    }
    lastStart = Date.now();
    const batch = takeBatch();
    active++;
    send(batch.map((item) => item.text))
      .then((translations) => {
        proven = true;
        batch.forEach((item, index) => item.resolve(translations[index]));
      }, (failure) => {
        error = failure.message;
        queue = batch.concat(queue);
      })
      .finally(() => {
        active--;
        if (stopped) return;
        report();
        pump();
      });
    report();
    if (queue.length) schedule(spacing);
  }

  return {
    // Resolves when translated; never rejects (failures show up in onStatus).
    translate(text) {
      let result = cache.get(text);
      if (!result) {
        result = new Promise((resolve) => queue.push({ text, resolve }));
        if (cache.size >= cacheSize) cache.delete(cache.keys().next().value);
        cache.set(text, result);
        schedule(delay); // let the rest of this pass join the batch
      }
      return result;
    },
    retry() {
      error = '';
      report();
      pump();
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      queue = [];
    },
  };
}
