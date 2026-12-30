// Collects single translation requests into batches, sends a few at a time and
// remembers every answer. A failed batch stays queued until retry().

export interface BatcherStatus {
  busy: boolean;
  error: string;
}

export interface BatcherOptions {
  maxChars?: number;
  maxItems?: number;
  concurrency?: number;
  spacing?: number; // ms between request starts
  delay?: number; // ms to wait for more texts before the first send
  cacheSize?: number;
  onStatus?: (status: BatcherStatus) => void;
}

export interface Batcher {
  // Resolves when translated; never rejects (failures show up in onStatus).
  translate(text: string): Promise<string>;
  retry(): void;
  stop(): void;
}

interface Item {
  text: string;
  resolve: (translation: string) => void;
}

// `send` resolves to one translation per text, in order.
export function createBatcher(send: (texts: string[]) => Promise<string[]>, {
  maxChars = 4000, maxItems = 24, concurrency = 2, spacing = 150, delay = 40,
  cacheSize = 5000, onStatus = () => {},
}: BatcherOptions = {}): Batcher {
  const cache = new Map<string, Promise<string>>();
  let queue: Item[] = [];
  let active = 0;
  let proven = false; // only one request at a time until one has succeeded
  let error = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastStart = 0;
  let stopped = false;

  const report = () => onStatus({ busy: active > 0 || (!error && queue.length > 0), error });

  function takeBatch(): Item[] {
    let count = 0;
    let chars = 0;
    for (const { text } of queue) {
      if (count >= maxItems || (count > 0 && chars + text.length > maxChars)) break;
      chars += text.length;
      count++;
    }
    return queue.splice(0, count);
  }

  const schedule = (ms: number) => { timer ??= setTimeout(pump, ms); };

  function pump(): void {
    clearTimeout(timer);
    timer = undefined;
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
        batch.forEach((item, index) => item.resolve(translations[index] ?? item.text));
      }, (failure: Error) => {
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
    translate(text) {
      let result = cache.get(text);
      if (!result) {
        result = new Promise<string>((resolve) => queue.push({ text, resolve }));
        const oldest = cache.keys().next().value;
        if (cache.size >= cacheSize && oldest !== undefined) cache.delete(oldest);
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
