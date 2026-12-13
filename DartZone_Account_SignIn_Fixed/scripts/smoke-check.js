'use strict';
const fs = require('node:fs');
const path = require('node:path');
const products = require('../data/products.json');
const root = path.resolve(__dirname, '..');
const errors = [];
const ids = new Set();

for (const product of products) {
  if (!product || typeof product.id !== 'string' || !/^[a-z0-9-]+$/.test(product.id)) {
    errors.push(`Invalid product ID: ${String(product?.id)}`);
    continue;
  }
  if (ids.has(product.id)) errors.push(`Duplicate product ID: ${product.id}`);
  ids.add(product.id);
  if (!product.name || !Number.isFinite(product.price) || product.price < 0) errors.push(`Invalid name or price: ${product.id}`);
  if (!Number.isInteger(product.stock) || product.stock < 0) errors.push(`Invalid stock: ${product.id}`);
  if (!Array.isArray(product.variants) || product.variants.some(v => typeof v !== 'string' || !v.trim())) errors.push(`Invalid variants: ${product.id}`);
  if (typeof product.image !== 'string' || !fs.existsSync(path.join(root, product.image))) errors.push(`Missing product image for ${product.id}: ${product.image}`);
}

for (const file of fs.readdirSync(root).filter(name => name.endsWith('.html'))) {
  const html = fs.readFileSync(path.join(root, file), 'utf8');
  for (const match of html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
    const value = match[1].trim();
    if (!value || value.includes('${') || value.startsWith('#') || /^(?:https?:|mailto:|tel:|data:|javascript:|\/\/)/i.test(value)) continue;
    const pathname = decodeURIComponent(value.split(/[?#]/, 1)[0]);
    if (!pathname || pathname.endsWith('/')) continue;
    if (!fs.existsSync(path.join(root, pathname))) errors.push(`${file}: missing local asset or page: ${value}`);
  }
}

if (errors.length) {
  console.error(`DartZone smoke check failed (${errors.length} issue(s)):`);
  for (const error of errors) console.error(` - ${error}`);
  process.exitCode = 1;
} else {
  console.log(`DartZone smoke check passed: ${products.length} products and local HTML assets verified.`);
}
