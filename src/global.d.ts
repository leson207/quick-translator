declare module '*.css' {
  const sheet: CSSStyleSheet; // imported with { type: 'css' }
  export default sheet;
}
