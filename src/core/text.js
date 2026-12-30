// Cuts long text into pieces of at most `size` characters, preferring to cut at
// a line break, then after a sentence, then at a space. pieces.join('') === text.
export function splitText(text, size) {
  const pieces = [];
  let rest = text;
  while (rest.length > size) {
    const window = rest.slice(0, size);
    const cut = lastBreak(window, /\n/g)
      || lastBreak(window, /[.!?][)"'”’]*\s|[。！？]/g)
      || lastBreak(window, /\s/g)
      // No break at all: cut at the limit, but never inside a surrogate pair.
      || (/[\uD800-\uDBFF]/.test(window[size - 1]) ? size - 1 : size);
    pieces.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest) pieces.push(rest);
  return pieces;
}

// End index of the last match, ignoring breaks so early that the piece would be tiny.
function lastBreak(window, pattern) {
  let end = 0;
  for (const match of window.matchAll(pattern)) end = match.index + match[0].length;
  return end > window.length / 2 ? end : 0;
}
