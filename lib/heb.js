// Fetches and normalizes public data from heb.com.
//
// HEB's site is a Next.js app: category pages embed their product data in a
// <script id="__NEXT_DATA__"> JSON blob, and the store you shop is chosen by the
// CURR_SESSION_STORE cookie. HEB changes these shapes now and then, so the
// parsers below walk the JSON looking for things that *look like* products or
// stores rather than hard-coding one exact path.

const ORIGIN = 'https://www.heb.com';

export const config = {
  newProductsPath: process.env.HEB_NEW_PRODUCTS_PATH || '/category/shop/new-products/490015',
  maxPages: Number(process.env.HEB_MAX_PAGES || 3),
  timeoutMs: Number(process.env.HEB_TIMEOUT_MS || 15000),
};

const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
};

export class HebError extends Error {
  constructor(code, message, status = 502) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function request(path, { storeId, method = 'GET', json, accept = 'text/html' } = {}) {
  const headers = { ...HEADERS, Accept: accept };
  if (storeId) headers.Cookie = `CURR_SESSION_STORE=${storeId}`;
  if (json) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(ORIGIN + path, {
      method,
      headers,
      body: json ? JSON.stringify(json) : undefined,
      redirect: 'follow',
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  } catch (err) {
    throw new HebError('unreachable', `Couldn't reach heb.com (${err.cause?.code || err.name}).`);
  }
  const body = await res.text();
  if (isBotWall(body)) {
    throw new HebError(
      'blocked',
      "HEB's bot protection blocked this request. This usually happens from cloud or VPN IPs; run the app from a home network.",
      503,
    );
  }
  if (!res.ok) throw new HebError('upstream', `heb.com answered ${res.status}.`);
  return body;
}

export function isBotWall(body) {
  return (
    body.length < 5000 &&
    /_Incapsula_Resource|incident_id|"incidentId"|Request unsuccessful/i.test(body)
  );
}

// ---------------------------------------------------------------- stores

export async function searchStores(query) {
  const body = await request('/commerce-api/v1/store/locator/address', {
    method: 'POST',
    accept: 'application/json',
    json: {
      address: query,
      curbsideOnly: false,
      radius: 100,
      nextAvailableTimeslot: false,
      includeMedical: false,
    },
  });
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    // An HTML page where JSON was expected is almost always the bot wall.
    if (/^\s*</.test(body)) {
      throw new HebError('blocked', "HEB's bot protection blocked the store search. Run the app from a home network.", 503);
    }
    throw new HebError('parse', 'HEB store search returned something unexpected.');
  }
  return parseStores(data);
}

export function parseStores(data) {
  const out = new Map();
  walk(data, (node, parent) => {
    const id = node.storeNumber ?? node.storeId ?? (node.name && node.city ? node.id : undefined);
    if (id == null || !node.name || typeof node.name !== 'string') return;
    const city = node.city ?? node.address?.locality ?? node.address?.city;
    if (!city) return;
    const key = String(id);
    if (out.has(key)) return;
    const distance = num(node.distance ?? parent?.distance);
    out.set(key, {
      id: key,
      name: titleCase(node.name),
      address: node.address1 ?? node.address?.streetAddress ?? (typeof node.address === 'string' ? node.address : ''),
      city: titleCase(city),
      state: node.state ?? node.address?.region ?? 'TX',
      zip: node.postalCode ?? node.zip ?? node.address?.postalCode ?? '',
      distance: distance != null ? Math.round(distance * 10) / 10 : null,
    });
    return false; // don't descend into a matched store
  });
  return [...out.values()].sort((a, b) => (a.distance ?? 1e9) - (b.distance ?? 1e9));
}

// -------------------------------------------------------------- products

export async function fetchNewProducts(storeId) {
  const pages = Array.from({ length: config.maxPages }, (_, i) => i + 1);
  const results = await Promise.allSettled(
    pages.map((page) =>
      request(`${config.newProductsPath}${page > 1 ? `?page=${page}` : ''}`, { storeId }),
    ),
  );

  const first = results[0];
  if (first.status === 'rejected') throw first.reason;

  const seen = new Set();
  const products = [];
  let storeName = null;
  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    const data = extractNextData(r.value);
    if (!data) continue;
    storeName ??= findStoreName(data, storeId);
    for (const p of parseProducts(data)) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      products.push(p);
    }
  }
  if (!products.length && !extractNextData(first.value)) {
    throw new HebError('parse', "HEB's page layout changed; couldn't find product data.");
  }
  return { storeId: String(storeId), storeName, products, fetchedAt: new Date().toISOString() };
}

export function extractNextData(html) {
  const m = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

function findStoreName(data, storeId) {
  let name = null;
  walk(data, (node) => {
    if (name) return false;
    if (String(node.storeNumber ?? node.storeId ?? '') === String(storeId) && typeof node.name === 'string') {
      name = titleCase(node.name);
      return false;
    }
  });
  return name;
}

export function parseProducts(data) {
  const out = [];
  walk(data, (node) => {
    const p = toProduct(node);
    if (!p) return;
    out.push(p);
    return false;
  });
  return out;
}

function toProduct(node) {
  const name = node.fullDisplayName ?? node.displayName;
  const id = node.id ?? node.productId;
  if (typeof name !== 'string' || id == null) return null;
  const image = firstImage(node.productImageUrls ?? node.carouselImageUrls ?? node.images ?? node.image);
  if (!image) return null;

  const sku = arr(node.SKUs ?? node.skus)[0] ?? {};
  const price = pickPrice(sku.contextPrices ?? node.contextPrices ?? sku.prices);
  const url = node.productPageURL ?? node.productPageUrl ?? node.url ?? sku.productPageURL;

  return {
    id: String(id),
    name: decode(name),
    brand: decode(node.brand?.name ?? node.brandName ?? (typeof node.brand === 'string' ? node.brand : '')),
    image: absolute(image, 'https://images.heb.com'),
    url: url ? absolute(url, ORIGIN) : `${ORIGIN}/product-detail/${id}`,
    size: sku.customerFriendlySize ?? node.customerFriendlySize ?? node.size ?? '',
    category: decode(
      node.productCategory?.name ??
        node.category?.name ??
        arr(node.breadcrumbs).at(-1)?.title ??
        arr(node.breadcrumbs).at(-1)?.name ??
        '',
    ),
    ...price,
    inStock: inStock(node, sku),
  };
}

function pickPrice(contextPrices) {
  const list = arr(contextPrices);
  if (!list.length) return { price: null, priceText: '', wasPrice: null, onSale: false, unitText: '' };
  const cp =
    list.find((c) => /CURBSIDE|ONLINE/i.test(c.context ?? '')) ??
    list.find((c) => /IN_STORE/i.test(c.context ?? '')) ??
    list[0];
  const list$ = num(cp.listPrice?.amount);
  const sale$ = num(cp.salePrice?.amount);
  const onSale = Boolean(cp.isOnSale) || (sale$ != null && list$ != null && sale$ < list$);
  const price = onSale && sale$ != null ? sale$ : list$ ?? sale$;
  const unit = onSale ? cp.unitSalePrice ?? cp.unitListPrice : cp.unitListPrice;
  return {
    price,
    priceText: price != null ? `$${price.toFixed(2)}` : '',
    wasPrice: onSale && list$ != null && list$ !== price ? list$ : null,
    onSale,
    unitText: unit?.formattedAmount ? `${unit.formattedAmount}${unit.unit ? ` / ${unit.unit.toLowerCase()}` : ''}` : '',
  };
}

function inStock(node, sku) {
  const state = node.inventory?.inventoryState ?? sku.inventory?.inventoryState ?? node.inventoryState;
  if (typeof state === 'string') return !/OUT/i.test(state);
  if (typeof node.isAvailable === 'boolean') return node.isAvailable;
  return null;
}

// --------------------------------------------------------------- helpers

function walk(root, visit) {
  const stack = [[root, null]];
  const seen = new Set();
  while (stack.length) {
    const [node, parent] = stack.pop();
    if (!node || typeof node !== 'object' || seen.has(node)) continue;
    seen.add(node);
    if (!Array.isArray(node) && visit(node, parent) === false) continue;
    const children = Array.isArray(node) ? node : Object.values(node);
    for (let i = children.length - 1; i >= 0; i--) stack.push([children[i], node]);
  }
}

function firstImage(v) {
  for (const item of arr(v)) {
    if (typeof item === 'string' && item) return item;
    if (item && typeof item === 'object') {
      const u = item.url ?? item.src ?? item.href;
      if (typeof u === 'string' && u) return u;
    }
  }
  return null;
}

const arr = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);
const num = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const absolute = (u, base) => (u.startsWith('//') ? `https:${u}` : new URL(u, base).href);
const decode = (s) =>
  String(s ?? '')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .trim();
const titleCase = (s) =>
  /[a-z]/.test(s) ? s : String(s).toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\bH-e-b\b/gi, 'H-E-B');
