import { test } from 'node:test';
import assert from 'node:assert/strict';

import { extractNextData, isBotWall, parseProducts, parseStores } from '../lib/heb.js';
import { Cache } from '../lib/cache.js';

const nextData = {
  props: {
    pageProps: {
      layout: {
        visualComponents: [
          {
            type: 'searchGridV2',
            items: [
              {
                id: '2229384',
                displayName: 'H-E-B Mango Habanero Salsa',
                fullDisplayName: 'H-E-B Mango Habanero Salsa, 16 oz',
                brand: { name: 'H-E-B', isOwnBrand: true },
                productImageUrls: [{ size: 'MEDIUM', url: 'https://images.heb.com/is/image/HEBGrocery/002229384' }],
                productPageURL: '/product-detail/h-e-b-mango-habanero-salsa/2229384',
                productCategory: { name: 'Salsa &amp; dip' },
                inventory: { inventoryState: 'IN_STOCK' },
                SKUs: [
                  {
                    customerFriendlySize: '16 oz',
                    contextPrices: [
                      { context: 'IN_STORE', listPrice: { amount: 3.48 }, salePrice: { amount: 3.48 } },
                      {
                        context: 'CURBSIDE',
                        isOnSale: true,
                        listPrice: { amount: 3.98 },
                        salePrice: { amount: 2.98 },
                        unitSalePrice: { formattedAmount: '$0.19', unit: 'OZ' },
                      },
                    ],
                  },
                ],
              },
              {
                id: '100',
                displayName: 'Brew Co Cold Brew',
                brand: { name: 'Brew Co' },
                productImageUrls: ['//images.heb.com/x.jpg'],
                inventory: { inventoryState: 'OUT_OF_STOCK' },
                SKUs: [{ contextPrices: [{ context: 'ONLINE', listPrice: { amount: '4.5' } }] }],
              },
              { id: 'nav', displayName: 'Not a product (no image)' },
            ],
          },
        ],
      },
    },
  },
};

test('extracts __NEXT_DATA__ from html', () => {
  const html = `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(nextData)}</script></html>`;
  assert.deepEqual(extractNextData(html), nextData);
  assert.equal(extractNextData('<html></html>'), null);
});

test('parses products with prices, sale and stock', () => {
  const [salsa, brew, ...rest] = parseProducts(nextData);
  assert.equal(rest.length, 0);

  assert.equal(salsa.id, '2229384');
  assert.equal(salsa.name, 'H-E-B Mango Habanero Salsa, 16 oz');
  assert.equal(salsa.brand, 'H-E-B');
  assert.equal(salsa.category, 'Salsa & dip');
  assert.equal(salsa.url, 'https://www.heb.com/product-detail/h-e-b-mango-habanero-salsa/2229384');
  assert.equal(salsa.price, 2.98);
  assert.equal(salsa.wasPrice, 3.98);
  assert.equal(salsa.onSale, true);
  assert.equal(salsa.unitText, '$0.19 / oz');
  assert.equal(salsa.inStock, true);

  assert.equal(brew.image, 'https://images.heb.com/x.jpg');
  assert.equal(brew.priceText, '$4.50');
  assert.equal(brew.onSale, false);
  assert.equal(brew.inStock, false);
  assert.equal(brew.url, 'https://www.heb.com/product-detail/100');
});

test('parses store locator results, nearest first', () => {
  const stores = parseStores({
    stores: [
      { distance: 4.27, store: { storeNumber: 92, name: 'SOUTH CONGRESS H-E-B', address1: '2400 S Congress Ave', city: 'AUSTIN', state: 'TX', postalCode: '78704' } },
      { distance: 1.1, store: { storeNumber: 737, name: 'Mueller H-E-B', address1: '1801 E 51st St', city: 'Austin', state: 'TX', postalCode: '78723' } },
    ],
  });
  assert.deepEqual(stores.map((s) => s.id), ['737', '92']);
  assert.equal(stores[1].name, 'South Congress H-E-B');
  assert.equal(stores[1].city, 'Austin');
  assert.equal(stores[1].distance, 4.3);
});

test('detects the bot wall', () => {
  assert.ok(isBotWall('<html><script src="/_Incapsula_Resource?x=1"></script></html>'));
  assert.ok(!isBotWall('<html>' + 'x'.repeat(6000) + '</html>'));
});

test('cache: dedupes in-flight loads and serves stale while refreshing', async () => {
  const cache = new Cache({ ttlMs: 20, staleMs: 1000 });
  let calls = 0;
  const loader = async () => ++calls;

  const [a, b] = await Promise.all([cache.get('k', loader), cache.get('k', loader)]);
  assert.equal(calls, 1);
  assert.equal(a.value, 1);
  assert.equal(b.value, 1);
  assert.equal((await cache.get('k', loader)).hit, 'fresh');

  await new Promise((r) => setTimeout(r, 30));
  const stale = await cache.get('k', loader);
  assert.equal(stale.hit, 'stale');
  assert.equal(stale.value, 1);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await cache.get('k', loader)).value, 2);
});
