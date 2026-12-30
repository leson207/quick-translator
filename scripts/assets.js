// Starts dist/ afresh with every file the compiler does not produce, so that
// dist/ on its own is the whole extension.
import { cpSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
cpSync('static', 'dist', { recursive: true }); // manifest and icons
cpSync('src', 'dist', { recursive: true, filter: (path) => !path.endsWith('.ts') }); // pages and styles
