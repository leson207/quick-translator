// Cuts long text into pieces of at most `size` characters, preferring to cut at
// a line break, then after a sentence, then at a space. pieces.join('') === text.
export function splitText(text: string, size: number): string[] {
  const pieces: string[] = [];
  let rest = text;
  while (rest.length > size) {
    const head = rest.slice(0, size);
    const cut = lastBreak(head, /\n/g)
      || lastBreak(head, /[.!?][)"'”’]*\s|[。！？]/g)
      || lastBreak(head, /\s/g)
      // No break at all: cut at the limit, but never inside a surrogate pair.
      || (/[\uD800-\uDBFF]/.test(head.charAt(size - 1)) ? size - 1 : size);
    pieces.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest) pieces.push(rest);
  return pieces;
}

// End index of the last match, ignoring breaks so early that the piece would be tiny.
function lastBreak(head: string, pattern: RegExp): number {
  let end = 0;
  for (const match of head.matchAll(pattern)) end = match.index + match[0].length;
  return end > head.length / 2 ? end : 0;
}
