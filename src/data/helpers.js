import { readFileSync } from 'node:fs';

const dictionary = JSON.parse(readFileSync(new URL('../i18n/en.json', import.meta.url), 'utf8'));
export const catalog = JSON.parse(readFileSync(new URL('./catalog.json', import.meta.url), 'utf8'));

const escapeAttr = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Returns the English string for a dotted key, e.g. t('nav.home'). Throws on a missing key. */
export function t(key) {
  const value = key.split('.').reduce((node, part) => (node ? node[part] : undefined), dictionary);
  if (typeof value !== 'string') {
    throw new Error(`Missing i18n key: ${key}`);
  }
  return value;
}

/** data-i18n="key" for text nodes. */
export const i18n = (key) => `data-i18n="${key}"`;

/** name="text" data-i18n-name="key" for attributes (placeholder, aria-label ...). */
export const attr = (name, key) => `${name}="${escapeAttr(t(key))}" data-i18n-${name}="${key}"`;

/** Data available in every EJS template. */
export const templateData = { t, i18n, attr, catalog };
