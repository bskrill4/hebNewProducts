// Fresh Drop: client. No storage: everything lives in memory and in the URL.

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

const els = {
  landing: $('#landing'),
  feed: $('#feed'),
  storePill: $('#storePill'),
  storePillName: $('#storePillName'),
  storeTitle: $('#storeTitle'),
  feedMeta: $('#feedMeta'),
  grid: $('#grid'),
  state: $('#state'),
  chips: $('#chips'),
  filter: $('#filterInput'),
  sale: $('#saleToggle'),
  sort: $('#sortSelect'),
  picker: $('#picker'),
  cardTpl: $('#cardTpl'),
};

const url = new URL(location.href);
const state = {
  store: url.searchParams.get('store') || '',
  q: url.searchParams.get('q') || '',
  cat: url.searchParams.get('cat') || '',
  sort: url.searchParams.get('sort') || 'featured',
  sale: url.searchParams.get('sale') === '1',
  data: null,
};
const storeNames = new Map(); // id -> name, learned from searches this session

// ------------------------------------------------------------------ api

const memo = new Map(); // url -> Promise<json>   (in-memory only, gone on reload)

function api(path, { fresh = false } = {}) {
  if (!fresh && memo.has(path)) return memo.get(path);
  const p = fetch(path, { headers: { Accept: 'application/json' } }).then(async (r) => {
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(body.error?.message || `Request failed (${r.status})`), { code: body.error?.code });
    return body;
  });
  memo.set(path, p);
  p.catch(() => memo.delete(path));
  return p;
}
const productsPath = (id) => `/api/products?store=${encodeURIComponent(id)}`;
const prefetch = (id) => api(productsPath(id)).catch(() => {});

// ----------------------------------------------------------------- week

// H-E-B's weekly ad runs Wednesday through Tuesday.
function adWeek(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  start.setDate(start.getDate() - ((start.getDay() - 3 + 7) % 7));
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  const fmt = (d, opts) => d.toLocaleDateString('en-US', opts);
  const sameMonth = start.getMonth() === end.getMonth();
  return `Week of ${fmt(start, { month: 'short', day: 'numeric' })} – ${fmt(end, sameMonth ? { day: 'numeric' } : { month: 'short', day: 'numeric' })}`;
}
$$('[data-week]').forEach((el) => (el.textContent = adWeek()));

// ------------------------------------------------------- store search UI

function storeSearch(input, list, { onPick }) {
  let timer, ctrl, active = -1, seq = 0;

  const items = () => $$('.store-option', list);
  const setActive = (i) => {
    const all = items();
    active = Math.max(-1, Math.min(i, all.length - 1));
    all.forEach((el, j) => el.setAttribute('aria-selected', String(j === active)));
    if (all[active]) {
      all[active].scrollIntoView({ block: 'nearest' });
      prefetch(all[active].dataset.id);
    }
  };

  const hint = (text, err = false) => {
    list.innerHTML = `<li class="store-hint${err ? ' err' : ''}"></li>`;
    list.firstChild.textContent = text;
  };

  async function run(q) {
    const my = ++seq;
    if (q.length < 2) return (list.innerHTML = '');
    hint('Searching stores…');
    try {
      const { stores } = await api(`/api/stores?q=${encodeURIComponent(q)}`);
      if (my !== seq) return;
      if (!stores.length) return hint(`No stores found near “${q}”. Try a ZIP code.`);
      list.innerHTML = '';
      stores.forEach((s, i) => {
        storeNames.set(s.id, s.name);
        const li = document.createElement('li');
        li.style.setProperty('--i', i);
        li.innerHTML = `
          <button class="store-option" type="button" role="option" aria-selected="false">
            <span class="num"></span>
            <span class="txt"><span class="nm"></span><span class="addr"></span></span>
            <span class="dist"></span>
          </button>`;
        const b = li.firstElementChild;
        b.dataset.id = s.id;
        $('.num', b).textContent = `#${s.id}`;
        $('.nm', b).textContent = s.name;
        $('.addr', b).textContent = [s.address, s.city, s.zip].filter(Boolean).join(', ');
        $('.dist', b).textContent = s.distance != null ? `${s.distance} mi` : '';
        b.addEventListener('pointerenter', () => prefetch(s.id), { once: true });
        b.addEventListener('focus', () => prefetch(s.id), { once: true });
        b.addEventListener('click', () => onPick(s));
        list.append(li);
      });
      active = -1;
    } catch (err) {
      if (my === seq) hint(err.message, true);
    }
  }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => run(input.value.trim()), 220);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      const all = items();
      const target = all[active] ?? (all.length === 1 ? all[0] : null);
      if (target) target.click();
      else { clearTimeout(timer); run(input.value.trim()); }
    }
  });
}

function pickStore(s) {
  if (els.picker.open) els.picker.close();
  storeNames.set(s.id, s.name);
  transition(() => {
    state.store = s.id;
    state.cat = '';
    state.q = '';
    els.filter.value = '';
    syncUrl(true);
    route();
  });
}

storeSearch($('#heroStoreInput'), $('#heroStoreResults'), { onPick: pickStore });
storeSearch($('#pickerInput'), $('#pickerResults'), { onPick: pickStore });

els.storePill.addEventListener('click', () => {
  els.picker.showModal();
  $('#pickerInput').select();
});
els.picker.addEventListener('click', (e) => {
  if (e.target === els.picker) els.picker.close(); // backdrop click
});

// ------------------------------------------------------------ routing

function syncUrl(push = false) {
  const u = new URL(location.href);
  u.search = '';
  if (state.store) u.searchParams.set('store', state.store);
  if (state.q) u.searchParams.set('q', state.q);
  if (state.cat) u.searchParams.set('cat', state.cat);
  if (state.sort !== 'featured') u.searchParams.set('sort', state.sort);
  if (state.sale) u.searchParams.set('sale', '1');
  history[push ? 'pushState' : 'replaceState'](null, '', u);
}

window.addEventListener('popstate', () => {
  const u = new URL(location.href);
  state.store = u.searchParams.get('store') || '';
  state.q = u.searchParams.get('q') || '';
  state.cat = u.searchParams.get('cat') || '';
  state.sort = u.searchParams.get('sort') || 'featured';
  state.sale = u.searchParams.get('sale') === '1';
  transition(route);
});

function transition(fn) {
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.startViewTransition(fn);
  } else fn();
}

function route() {
  const hasStore = Boolean(state.store);
  els.landing.hidden = hasStore;
  els.feed.hidden = !hasStore;
  els.storePill.hidden = !hasStore;
  if (!hasStore) {
    document.title = 'Fresh Drop · New at H‑E‑B';
    setTimeout(() => $('#heroStoreInput').focus({ preventScroll: true }), 50);
    return;
  }
  els.filter.value = state.q;
  els.sort.value = state.sort;
  els.sale.setAttribute('aria-pressed', String(state.sale));
  loadStore(state.store);
}

// -------------------------------------------------------------- feed

let loadSeq = 0;

async function loadStore(id, { fresh = false } = {}) {
  const my = ++loadSeq;
  const knownName = storeNames.get(id);
  setStoreName(knownName || `H‑E‑B #${id}`);
  state.data = null;
  els.chips.innerHTML = '';
  $('#toolbar').hidden = false;
  els.feedMeta.textContent = 'Checking the shelves…';
  els.state.hidden = true;
  renderSkeletons();

  try {
    const data = await api(productsPath(id), { fresh });
    if (my !== loadSeq) return;
    state.data = data;
    setStoreName(data.storeName || knownName || `H‑E‑B #${id}`);
    renderChips();
    render();
  } catch (err) {
    if (my !== loadSeq) return;
    els.grid.innerHTML = '';
    els.feedMeta.textContent = '';
    $('#toolbar').hidden = true;
    showState({
      art: err.code === 'blocked' ? '🛡️' : '🛒',
      title: err.code === 'blocked' ? 'H‑E‑B turned us away' : 'Couldn’t load this store',
      body: err.message,
      action: { label: 'Try again', fn: () => loadStore(id, { fresh: true }) },
    });
  }
}

function setStoreName(name) {
  els.storeTitle.textContent = name;
  els.storePillName.textContent = name;
  document.title = `New at ${name} · Fresh Drop`;
}

function renderSkeletons() {
  els.grid.setAttribute('aria-busy', 'true');
  els.grid.innerHTML = Array.from({ length: 12 }, () => `
    <div class="card skeleton" aria-hidden="true">
      <div class="card-media"></div>
      <div class="card-body"><span class="sk" style="width:40%"></span><span class="sk" style="width:85%"></span><span class="sk" style="width:60%"></span><span class="sk" style="width:30%;height:18px;margin-top:18px"></span></div>
    </div>`).join('');
}

function renderChips() {
  const counts = new Map();
  for (const p of state.data.products) {
    if (p.category) counts.set(p.category, (counts.get(p.category) || 0) + 1);
  }
  if (state.cat && !counts.has(state.cat)) state.cat = '';
  const cats = [...counts].sort((a, b) => b[1] - a[1]);
  els.chips.hidden = cats.length < 2;
  els.chips.innerHTML = '';
  const make = (label, value, count) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.setAttribute('aria-pressed', String(state.cat === value));
    b.innerHTML = '<span></span><span class="ct"></span>';
    b.firstChild.textContent = label;
    b.lastChild.textContent = count;
    b.addEventListener('click', () => {
      state.cat = state.cat === value ? '' : value;
      $$('.chip', els.chips).forEach((c) => c.setAttribute('aria-pressed', 'false'));
      $$('.chip', els.chips)[state.cat ? cats.findIndex(([c]) => c === state.cat) + 1 : 0].setAttribute('aria-pressed', 'true');
      syncUrl();
      render();
    });
    els.chips.append(b);
  };
  make('All', '', state.data.products.length);
  cats.forEach(([c, n]) => make(c, c, n));
}

const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

function visibleProducts() {
  const q = state.q.toLowerCase().split(/\s+/).filter(Boolean);
  let list = state.data.products.filter((p) => {
    if (state.cat && p.category !== state.cat) return false;
    if (state.sale && !p.onSale) return false;
    if (q.length) {
      const hay = `${p.name} ${p.brand} ${p.category}`.toLowerCase();
      if (!q.every((t) => hay.includes(t))) return false;
    }
    return true;
  });
  // Items without a price always sink to the bottom.
  const byPrice = (dir) => (a, b) =>
    (a.price == null) - (b.price == null) || dir * ((a.price ?? 0) - (b.price ?? 0));
  switch (state.sort) {
    case 'price-asc': list = list.sort(byPrice(1)); break;
    case 'price-desc': list = list.sort(byPrice(-1)); break;
    case 'name': list = list.sort((a, b) => collator.compare(a.name, b.name)); break;
    case 'brand': list = list.sort((a, b) => collator.compare(a.brand, b.brand) || collator.compare(a.name, b.name)); break;
  }
  return list;
}

function render() {
  if (!state.data) return;
  const all = state.data.products;
  const list = visibleProducts();
  const onSale = all.filter((p) => p.onSale).length;

  const meta = [
    `<b>${all.length}</b> new item${all.length === 1 ? '' : 's'}`,
    onSale ? `<b>${onSale}</b> already on sale` : '',
    `updated ${timeAgo(state.data.fetchedAt)}`,
  ].filter(Boolean);
  els.feedMeta.innerHTML = meta.join(' · ');

  els.grid.setAttribute('aria-busy', 'false');
  const frag = document.createDocumentFragment();
  list.forEach((p, i) => frag.append(card(p, i)));
  els.grid.replaceChildren(frag);

  if (!all.length) {
    showState({ art: '🌱', title: 'Nothing new yet', body: 'This store has no new products listed this week. Check back after Wednesday’s refresh.' });
  } else if (!list.length) {
    showState({
      art: '🔍',
      title: 'No matches',
      body: 'Nothing new matches those filters.',
      action: { label: 'Clear filters', fn: clearFilters },
    });
  } else {
    els.state.hidden = true;
  }
}

function card(p, i) {
  const node = els.cardTpl.content.firstElementChild.cloneNode(true);
  node.style.setProperty('--i', i);
  node.style.setProperty('--tint', tint(p.category || p.brand || p.name));
  node.href = p.url;
  if (p.url === '#') node.removeAttribute('target');
  node.setAttribute('aria-label', `${p.name}${p.priceText ? `, ${p.priceText}` : ''}${p.onSale ? ', on sale' : ''}`);

  const media = $('.card-media', node);
  const img = $('img', node);
  const fallback = () => {
    img.remove();
    const e = document.createElement('span');
    e.className = 'emoji';
    e.textContent = p.emoji || '🛍️';
    media.append(e);
  };
  if (p.image) {
    img.src = p.image;
    img.addEventListener('error', fallback, { once: true });
  } else fallback();

  if (p.onSale) {
    node.classList.add('sale');
    media.insertAdjacentHTML('beforeend', '<span class="badge badge--sale">Sale</span>');
  } else if (p.inStock === false) {
    node.classList.add('oos');
    media.insertAdjacentHTML('beforeend', '<span class="badge badge--oos">Out of stock</span>');
  }

  $('.card-brand', node).textContent = p.brand || p.category || '';
  $('.card-name', node).textContent = p.name;
  $('.card-size', node).textContent = p.size || '';
  $('.price', node).textContent = p.priceText || 'See price';
  $('.was', node).textContent = p.wasPrice != null ? `$${p.wasPrice.toFixed(2)}` : '';
  $('.unit', node).textContent = p.unitText || '';
  return node;
}

function showState({ art, title, body, action }) {
  els.state.hidden = false;
  els.state.innerHTML = '<div class="art"></div><h2></h2><p></p>';
  $('.art', els.state).textContent = art;
  $('h2', els.state).textContent = title;
  $('p', els.state).textContent = body;
  if (action) {
    const b = document.createElement('button');
    b.className = 'btn';
    b.type = 'button';
    b.textContent = action.label;
    b.addEventListener('click', action.fn);
    els.state.append(b);
  }
}

function clearFilters() {
  state.q = '';
  state.cat = '';
  state.sale = false;
  els.filter.value = '';
  els.sale.setAttribute('aria-pressed', 'false');
  $$('.chip', els.chips).forEach((c, i) => c.setAttribute('aria-pressed', String(i === 0)));
  syncUrl();
  render();
}

// --------------------------------------------------------- controls

let filterTimer;
els.filter.addEventListener('input', () => {
  clearTimeout(filterTimer);
  filterTimer = setTimeout(() => {
    state.q = els.filter.value.trim();
    syncUrl();
    render();
  }, 90);
});
els.filter.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && els.filter.value) {
    els.filter.value = '';
    els.filter.dispatchEvent(new Event('input'));
  }
});
els.sale.addEventListener('click', () => {
  state.sale = !state.sale;
  els.sale.setAttribute('aria-pressed', String(state.sale));
  syncUrl();
  render();
});
els.sort.addEventListener('change', () => {
  state.sort = els.sort.value;
  syncUrl();
  render();
});

document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || els.picker.open) return;
  e.preventDefault();
  (state.store ? els.filter : $('#heroStoreInput')).focus();
});

const topbar = $('.topbar');
addEventListener('scroll', () => topbar.classList.toggle('scrolled', scrollY > 8), { passive: true });

// Keep "updated N min ago" honest.
setInterval(() => {
  if (!state.data) return;
  els.feedMeta.innerHTML = els.feedMeta.innerHTML.replace(/updated .*$/, `updated ${timeAgo(state.data.fetchedAt)}`);
}, 60_000);

// ------------------------------------------------------------ helpers

function tint(key) {
  let h = 0;
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const hue = h % 360;
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  return dark ? `hsl(${hue} 22% 20%)` : `hsl(${hue} 55% 94%)`;
}

function timeAgo(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso)) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return `${h} hr${h === 1 ? '' : 's'} ago`;
}

// ------------------------------------------------------------- boot

api('/api/config').then(({ demo }) => ($('#demoBanner').hidden = !demo)).catch(() => {});
route();
