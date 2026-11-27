/**
 * Dependency-free renderer: turns src/*.html (EJS) into static pages in docs/.
 * Same output as `npm run build`, but without Vite. Useful for a quick preview
 * and as a fallback if the build tooling is not installed.
 *
 *   node scripts/render-preview.mjs
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { templateData } from '../src/data/helpers.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = resolve(root, 'src');
const outDir = resolve(root, 'docs');

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&#34;')
    .replace(/'/g, '&#39;');

function compile(source) {
  const tag = /<%([-=#]?)([\s\S]*?)%>/g;
  let code = 'let __out = "";\n';
  let last = 0;
  let match;
  while ((match = tag.exec(source)) !== null) {
    code += `__out += ${JSON.stringify(source.slice(last, match.index))};\n`;
    const [, flag, body] = match;
    if (flag === '-') code += `__out += (${body.trim()});\n`;
    else if (flag === '=') code += `__out += __esc(${body.trim()});\n`;
    else if (flag !== '#') code += `${body}\n`;
    last = tag.lastIndex;
  }
  code += `__out += ${JSON.stringify(source.slice(last))};\nreturn __out;`;
  return new Function('__locals', '__esc', '__include', `with (__locals) {\n${code}\n}`);
}

function render(file, data) {
  const dir = dirname(file);
  const include = (name, includeData = {}) => {
    const withExt = name.endsWith('.ejs') ? name : `${name}.ejs`;
    const candidates = [resolve(dir, withExt), resolve(srcDir, withExt)];
    const found = candidates.find((candidate) => existsSync(candidate));
    if (!found) throw new Error(`Cannot include "${name}" from ${file}`);
    return render(found, { ...data, ...includeData });
  };
  const locals = { ...data, include };
  return compile(readFileSync(file, 'utf8'))(locals, escapeHtml, include);
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const pages = readdirSync(srcDir).filter((name) => name.endsWith('.html'));
for (const page of pages) {
  const html = render(resolve(srcDir, page), templateData)
    .replace(/^[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n');
  writeFileSync(resolve(outDir, page), html);
  console.log(`rendered ${page}`);
}
cpSync(resolve(srcDir, 'assets'), resolve(outDir, 'assets'), { recursive: true });
console.log(`copied assets, output: ${outDir}`);
