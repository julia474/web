const API_URL = 'http://localhost:3000';
const PAGE_SIZE = 9;

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (m) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[m]));
}

class HttpClient {
  constructor(baseURL, { timeout = 8000 } = {}) {
    this.baseURL = baseURL;
    this.timeout = timeout;
    this._staticDbPromise = null;
  }

  async _getStaticDb() {
    if (!this._staticDbPromise) {
      this._staticDbPromise = fetch('./db.json').then((res) => {
        if (!res.ok) throw new Error('Could not load fallback db.json');
        return res.json();
      });
    }
    return this._staticDbPromise;
  }

  async _fallbackRequest(path, { method = 'GET', body } = {}) {
    const db = await this._getStaticDb();
    const [rawPath, queryString] = path.split('?');
    const parts = rawPath.replace(/^\/+/, '').split('/');
    const resource = parts[0];
    const id = parts[1];

    if (method === 'GET') {
      const list = Array.isArray(db[resource]) ? [...db[resource]] : [];
      if (id) {
        const item = list.find((x) => String(x.id) === String(id));
        if (!item) throw new Error('Not found');
        return { data: item, total: 1 };
      }
      if (queryString) {
        const params = new URLSearchParams(queryString);
        const filtered = list.filter((item) => {
          for (const [k, v] of params.entries()) {
            if (!k.startsWith('_') && String(item[k]) !== String(v)) return false;
          }
          return true;
        });
        return { data: filtered, total: filtered.length };
      }
      return { data: list, total: list.length };
    }

    if (method === 'PATCH' && id) {
      const list = db[resource] || [];
      const item = list.find((x) => String(x.id) === String(id));
      if (item && body) Object.assign(item, body);
      return { data: item || body, total: 1 };
    }

    if (method === 'POST') {
      const created = { id: Date.now(), ...body };
      if (Array.isArray(db[resource])) db[resource].push(created);
      return { data: created, total: 1 };
    }

    throw new Error('Unsupported fallback method');
  }

  async request(path, { method = 'GET', body, signal } = {}) {
    const isLocalHost = ['localhost', '127.0.0.1'].includes(window.location.hostname);
    if (!isLocalHost) {
      return this._fallbackRequest(path, { method, body });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeout);
    if (signal) {
      signal.addEventListener('abort', () => controller.abort(), { once: true });
    }

    try {
      const res = await fetch(`${this.baseURL}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`Request failed with status ${res.status}`);
      const headerTotal = res.headers.get('X-Total-Count');
      const json = await res.json();
      if (json && !Array.isArray(json) && Array.isArray(json.data)) {
        return { data: json.data, total: Number(json.items ?? json.data.length) };
      }
      return { data: json, total: headerTotal !== null ? Number(headerTotal) : json.length };
    } catch (err) {
      if (err.name === 'AbortError' && signal?.aborted) throw err;
      try {
        return await this._fallbackRequest(path, { method, body });
      } catch {
        throw new Error(err.message || 'Network error. Is json-server running?');
      }
    } finally {
      clearTimeout(timer);
    }
  }

  get(path, opts) { return this.request(path, { ...opts, method: 'GET' }); }
  post(path, body) { return this.request(path, { method: 'POST', body }); }
  patch(path, body) { return this.request(path, { method: 'PATCH', body }); }
}

class RequestCache {
  constructor({ ttl = 60_000 } = {}) {
    this.ttl = ttl;
    this.map = new Map();
  }

  get(key) {
    const entry = this.map.get(key);
    if (!entry) return null;
    if (Date.now() - entry.time > this.ttl) {
      this.map.delete(key);
      return null;
    }
    return entry.value;
  }

  set(key, value) {
    this.map.set(key, { value, time: Date.now() });
  }

  clear() {
    this.map.clear();
  }
}

class ItemService {
  constructor(client, cache) {
    this.client = client;
    this.cache = cache;
  }

  async getAllEnriched(signal) {
    const cacheKey = '/enriched_courses';
    const cached = this.cache.get(cacheKey);
    if (cached) return cached;

    const [{ data: courses }, { data: categories }, { data: instructors }] = await Promise.all([
      this.client.get('/courses', { signal }),
      this.client.get('/categories', { signal }),
      this.client.get('/instructors', { signal }).catch(() => ({ data: [] })),
    ]);

    const catMap = new Map(categories.map((c) => [String(c.id), c]));
    const instMap = new Map(instructors.map((i) => [String(i.id), i]));

    const enriched = courses.map((c) => ({
      ...c,
      category: c.category || catMap.get(String(c.categoryId)) || { name: 'Course', slug: '' },
      instructor: c.instructor || instMap.get(String(c.instructorId)) || { name: 'CodePath Mentor' },
    }));

    const result = { courses: enriched, categories };
    this.cache.set(cacheKey, result);
    return result;
  }

  async getCourses(params = '', signal) {
    const { courses } = await this.getAllEnriched(signal);
    const q = new URLSearchParams(params);
    let list = [...courses];

    if (q.get('_sort') === 'likes' && q.get('_limit')) {
      list.sort((a, b) => Number(b.likes || 0) - Number(a.likes || 0));
      list = list.slice(0, Number(q.get('_limit')));
    }
    return { data: list, total: list.length };
  }

  async getCourseById(id, signal) {
    const { courses } = await this.getAllEnriched(signal);
    const course = courses.find((c) => String(c.id) === String(id));
    if (!course) throw new Error('Course not found');
    const { data: reviews } = await this.client.get(`/reviews?courseId=${id}`, { signal }).catch(() => ({ data: [] }));
    return { data: { ...course, reviews } };
  }

  async getCategories() {
    const { categories } = await this.getAllEnriched();
    return { data: categories };
  }

  async setLikes(id, likes) {
    const res = await this.client.patch(`/courses/${id}`, { likes });
    this.cache.clear();
    return res;
  }

  async createEnrollment(payload) {
    const res = await this.client.post('/enrollments', payload);
    this.cache.clear();
    return res;
  }
}

class ListView {
  constructor(root, { onRetry } = {}) {
    this.root = root;
    this.onRetry = onRetry;
  }

  renderLoading(count = PAGE_SIZE) {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'true');
    this.root.innerHTML = Array.from({ length: count })
      .map(() => '<li class="card-list__item"><article class="card" aria-hidden="true" style="min-height:280px;opacity:0.55;"><div class="card__body"><p class="card__meta">Loading...</p></div></article></li>')
      .join('');
  }

  renderError(message) {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'false');
    this.root.innerHTML = `
      <li class="card-list__item" style="grid-column:1/-1;">
        <div role="alert" style="padding:1.5rem;border:1px solid #d32f2f;border-radius:12px;">
          <p>${escapeHtml(message)}</p>
          <button class="button button--secondary" type="button" data-action="retry" style="margin-top:0.75rem;">Retry</button>
        </div>
      </li>`;
    this.root.querySelector('[data-action="retry"]')?.addEventListener('click', () => this.onRetry?.());
  }

  renderEmpty() {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'false');
    this.root.innerHTML = '<li class="card-list__item" style="grid-column:1/-1;"><p>No courses match your filters. Try resetting filters.</p></li>';
  }

  render(items) {
    if (!this.root) return;
    this.root.setAttribute('aria-busy', 'false');
    if (!items.length) return this.renderEmpty();
    this.root.innerHTML = items.map((c) => this.cardTemplate(c)).join('');
  }

  cardTemplate(course) {
    const catName = course.category?.name || 'Course';
    const instName = course.instructor?.name || 'CodePath Mentor';
    const lvl = course.level ? course.level[0].toUpperCase() + course.level.slice(1) : '';
    return `
      <li class="card-list__item">
        <article class="card" data-id="${course.id}">
          <picture class="card__media">
            <img class="card__img" src="${escapeHtml(course.image)}" alt="${escapeHtml(course.title)}" width="640" height="360" loading="lazy">
          </picture>
          <div class="card__body">
            <p class="card__category">${escapeHtml(catName)}</p>
            <h3 class="card__title">
              <a class="card__link" href="details.html#/item/${course.id}">${escapeHtml(course.title)}</a>
            </h3>
            <p class="card__meta">${escapeHtml(instName)} · ${course.hours} h · ${escapeHtml(lvl)}</p>
            <p class="card__rating">${course.rating} rating · ${course.reviewsCount} reviews · $${course.price}</p>
            <div style="display:flex;gap:0.5rem;align-items:center;margin-top:auto;">
              <a class="card__button button button--primary" href="details.html#/item/${course.id}" style="flex:1;">View course</a>
              <button class="button ${isCourseLiked(course.id) ? 'button--primary' : 'button--secondary'}" type="button" data-action="like" data-likes="${course.likes}" aria-pressed="${isCourseLiked(course.id)}" aria-label="Like ${escapeHtml(course.title)}">${isCourseLiked(course.id) ? '♥' : '♡'} ${course.likes}</button>
            </div>
          </div>
        </article>
      </li>`;
  }
}

class Paginator {
  constructor(root, { onChange }) {
    this.root = root;
    this.onChange = onChange;
    this.root?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-page]');
      if (!btn || btn.disabled) return;
      e.preventDefault();
      this.onChange(Number(btn.dataset.page));
    });
  }

  render({ page, total, limit }) {
    if (!this.root) return;
    const totalPages = Math.ceil(total / limit);
    if (totalPages <= 1) {
      this.root.innerHTML = '';
      return;
    }
    let html = `<li class="pagination__item"><button class="button button--ghost" type="button" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>Previous</button></li>`;
    for (let p = 1; p <= totalPages; p++) {
      html += `<li class="pagination__item"><a class="pagination__link" href="?page=${p}" data-page="${p}" ${p === page ? 'aria-current="page"' : ''}>${p}</a></li>`;
    }
    html += `<li class="pagination__item"><button class="button button--secondary" type="button" data-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''}>Next</button></li>`;
    this.root.innerHTML = html;
  }
}

class HashRouter {
  constructor(routes, { notFound } = {}) {
    this.routes = routes.map(({ path, handler }) => ({
      handler,
      pattern: new RegExp(`^${path.replace(/:\w+/g, '([^/]+)')}$`),
    }));
    this.notFound = notFound;
    window.addEventListener('hashchange', () => this.resolve());
  }

  resolve() {
    const path = window.location.hash.slice(1) || '/item/1';
    for (const route of this.routes) {
      const match = path.match(route.pattern);
      if (match) return route.handler(...match.slice(1));
    }
    return this.notFound?.(path);
  }
}

const http = new HttpClient(API_URL);
const cache = new RequestCache({ ttl: 60_000 });
const itemService = new ItemService(http, cache);

function initNav() {
  const burger = document.querySelector('.header__burger');
  const nav = document.querySelector('#main-nav');
  if (!burger || !nav) return;
  burger.addEventListener('click', () => {
    const expanded = burger.getAttribute('aria-expanded') === 'true';
    burger.setAttribute('aria-expanded', String(!expanded));
    nav.classList.toggle('is-open');
    nav.style.display = !expanded ? 'block' : '';
  });
}

const LIKED_KEY = 'codepath_liked_courses';

function getLikedIds() {
  try {
    return JSON.parse(localStorage.getItem(LIKED_KEY) || '[]').map(Number);
  } catch {
    return [];
  }
}

function isCourseLiked(id) {
  return getLikedIds().includes(Number(id));
}

function setCourseLiked(id, liked) {
  const numId = Number(id);
  const current = new Set(getLikedIds());
  if (liked) current.add(numId);
  else current.delete(numId);
  localStorage.setItem(LIKED_KEY, JSON.stringify([...current]));
}

function attachLikeHandler(container, statusEl) {
  container?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action="like"]');
    if (!btn || btn.disabled) return;
    const card = btn.closest('[data-id]');
    const id = Number(card.dataset.id);
    const prevLikes = Number(btn.dataset.likes);
    const wasLiked = isCourseLiked(id);
    const willLike = !wasLiked;
    const nextLikes = Math.max(0, prevLikes + (willLike ? 1 : -1));

    const applyVisual = (liked, count) => {
      btn.dataset.likes = String(count);
      btn.setAttribute('aria-pressed', String(liked));
      btn.textContent = `${liked ? '♥' : '♡'} ${count}`;
      btn.classList.toggle('button--primary', liked);
      btn.classList.toggle('button--secondary', !liked);
    };

    btn.disabled = true;
    setCourseLiked(id, willLike);
    applyVisual(willLike, nextLikes);

    try {
      const { data } = await itemService.setLikes(id, nextLikes);
      applyVisual(willLike, data.likes);
    } catch {
      setCourseLiked(id, wasLiked);
      applyVisual(wasLiked, prevLikes);
      if (statusEl) statusEl.textContent = 'Could not save your like. Check json-server.';
    } finally {
      btn.disabled = false;
    }
  });
}

async function initHomePage() {
  const featuredGrid = document.querySelector('.featured .card-list');
  const categoryList = document.querySelector('.category-list');
  if (!featuredGrid && !categoryList) return;

  const view = featuredGrid ? new ListView(featuredGrid, { onRetry: initHomePage }) : null;
  view?.renderLoading(3);

  try {
    const [{ data: courses }, { data: allCourses }, { data: categories }] = await Promise.all([
      itemService.getCourses('_sort=likes&_order=desc&_limit=3'),
      itemService.getCourses(),
      itemService.getCategories(),
    ]);

    if (featuredGrid && view) {
      view.render(courses);
      attachLikeHandler(featuredGrid);
    }

    if (categoryList) {
      categoryList.innerHTML = categories.map((cat) => {
        const count = allCourses.filter((c) => String(c.categoryId) === String(cat.id)).length;
        return `
          <li class="category-list__item">
            <div class="category">
              <h3 class="category__title">${escapeHtml(cat.name)}</h3>
              <p class="category__count">${count} courses</p>
              <a class="category__link" href="list.html?category=${encodeURIComponent(cat.slug)}">Explore</a>
            </div>
          </li>`;
      }).join('');
    }
  } catch (err) {
    view?.renderError(err.message);
  }
}

function initCatalogPage() {
  const catalogGrid = document.querySelector('.catalog__results .card-list, .card-list');
  if (!catalogGrid || !document.querySelector('.catalog')) return;

  const searchInput = document.querySelector('#q');
  const sortSelect = document.querySelector('#sort');
  const sortForm = document.querySelector('form.sort');
  const countEl = document.querySelector('#results-count');
  const filterForm = document.querySelector('form.filters');

  let abortCtrl = null;
  let debounceTimer = null;

  const view = new ListView(catalogGrid, { onRetry: () => loadCourses() });
  const paginator = new Paginator(document.querySelector('.pagination__list'), {
    onChange: (page) => {
      state.page = page;
      syncUrl();
      loadCourses();
    },
  });

  function readStateFromUrl() {
    const p = new URLSearchParams(window.location.search);
    return {
      q: p.get('q') || '',
      category: p.get('category') || '',
      level: p.get('level') || '',
      sort: p.get('sort') || 'popular',
      page: Math.max(1, Number(p.get('page') || 1)),
    };
  }

  let state = readStateFromUrl();

  function syncControlsFromState() {
    if (searchInput) searchInput.value = state.q;
    if (sortSelect) sortSelect.value = state.sort;
    document.querySelectorAll('input[name="category"]').forEach((cb) => {
      cb.checked = cb.value === state.category;
    });
    document.querySelectorAll('input[name="level"]').forEach((cb) => {
      cb.checked = cb.value === state.level;
    });
  }

  function syncUrl(replace = false) {
    const p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.category) p.set('category', state.category);
    if (state.level) p.set('level', state.level);
    if (state.sort && state.sort !== 'popular') p.set('sort', state.sort);
    if (state.page > 1) p.set('page', String(state.page));
    const url = p.toString() ? `${window.location.pathname}?${p}` : window.location.pathname;
    if (replace) window.history.replaceState(state, '', url);
    else window.history.pushState(state, '', url);
  }

async function loadCourses() {
    if (abortCtrl) abortCtrl.abort();
    abortCtrl = new AbortController();

    view.renderLoading(PAGE_SIZE);

    try {
      const { courses: allCourses } = await itemService.getAllEnriched(abortCtrl.signal);
      let filtered = [...allCourses];

      if (state.q) {
        const query = state.q.toLowerCase();
        filtered = filtered.filter(
          (c) =>
            c.title?.toLowerCase().includes(query) ||
            c.summary?.toLowerCase().includes(query) ||
            c.instructor?.name?.toLowerCase().includes(query)
        );
      }

      if (state.category) {
        filtered = filtered.filter((c) => c.category?.slug === state.category);
      }

      if (state.level) {
        filtered = filtered.filter((c) => c.level === state.level);
      }

      if (state.sort === 'popular') {
        filtered.sort((a, b) => Number(b.likes || 0) - Number(a.likes || 0));
      } else if (state.sort === 'rating') {
        filtered.sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
      } else if (state.sort === 'newest') {
        filtered.sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')));
      } else if (state.sort === 'title') {
        filtered.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
      }

      const total = filtered.length;
      const startIdx = (state.page - 1) * PAGE_SIZE;
      const pageItems = filtered.slice(startIdx, startIdx + PAGE_SIZE);

      const start = total === 0 ? 0 : startIdx + 1;
      const end = Math.min(state.page * PAGE_SIZE, total);
      if (countEl) countEl.textContent = `Showing ${start} to ${end} of ${total} courses`;

      view.render(pageItems);
      paginator.render({ page: state.page, total, limit: PAGE_SIZE });
    } catch (err) {
      if (err.name === 'AbortError') return;
      view.renderError(err.message);
    }
  }

  searchInput?.addEventListener('input', (e) => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      state.q = e.target.value.trim();
      state.page = 1;
      syncUrl();
      loadCourses();
    }, 350);
  });

  sortSelect?.addEventListener('change', (e) => {
    state.sort = e.target.value;
    state.page = 1;
    syncUrl();
    loadCourses();
  });

  sortForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    state.sort = sortSelect?.value || 'popular';
    state.page = 1;
    syncUrl();
    loadCourses();
  });

  filterForm?.addEventListener('change', (e) => {
    const target = e.target;
    if (target.name === 'category') {
      document.querySelectorAll('input[name="category"]').forEach((cb) => { if (cb !== target) cb.checked = false; });
      state.category = target.checked ? target.value : '';
    }
    if (target.name === 'level') {
      document.querySelectorAll('input[name="level"]').forEach((cb) => { if (cb !== target) cb.checked = false; });
      state.level = target.checked ? target.value : '';
    }
    state.page = 1;
    syncUrl();
    loadCourses();
  });

  filterForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    state.q = searchInput?.value.trim() || '';
    state.page = 1;
    syncUrl();
    loadCourses();
  });

  filterForm?.addEventListener('reset', (e) => {
    e.preventDefault();
    state = { q: '', category: '', level: '', sort: 'popular', page: 1 };
    syncControlsFromState();
    syncUrl();
    loadCourses();
  });

  window.addEventListener('popstate', () => {
    state = readStateFromUrl();
    syncControlsFromState();
    loadCourses();
  });

  attachLikeHandler(catalogGrid, countEl);
  syncControlsFromState();
  syncUrl(true);
  loadCourses();
}

function initDetailsPage() {
  const detailsMain = document.querySelector('.details__main');
  if (!detailsMain) return;

  async function renderCourse(id) {
    try {
      const { data: course } = await itemService.getCourseById(id);
      const titleEl = document.querySelector('.details__title');
      const leadEl = document.querySelector('.details__lead');
      const crumbCur = document.querySelector('.breadcrumb__item[aria-current="page"]');
      const crumbCat = document.querySelectorAll('.breadcrumb__link')[2];
      const enrollBtn = document.querySelector('.enroll-card .button--primary');

      if (titleEl) titleEl.textContent = course.title;
      if (leadEl) leadEl.textContent = course.summary;
      if (crumbCur) crumbCur.textContent = course.title;
      if (crumbCat && course.category) {
        crumbCat.textContent = course.category.name;
        crumbCat.href = `list.html?category=${encodeURIComponent(course.category.slug)}`;
      }
      if (enrollBtn) enrollBtn.href = `form.html?courseId=${course.id}`;

      const favKey = 'codepath_favorites';
      const getFavs = () => JSON.parse(localStorage.getItem(favKey) || '[]');
      const isFav = () => getFavs().includes(course.id);

      detailsMain.innerHTML = `
        <div class="details__media">
          <img class="details__img" src="${escapeHtml(course.image)}" alt="${escapeHtml(course.title)}" width="1280" height="720">
        </div>
        <div class="details__actions" style="display:flex;gap:0.75rem;margin-bottom:1.5rem;">
          <button class="button button--secondary" type="button" id="fav-btn">
            ${isFav() ? 'Saved in favorites' : 'Add to favorites'}
          </button>
          <button class="button ${isCourseLiked(course.id) ? 'button--primary' : 'button--ghost'}" type="button" id="detail-like-btn" aria-pressed="${isCourseLiked(course.id)}">
            ${isCourseLiked(course.id) ? '♥' : '♡'} ${course.likes} likes
          </button>
          
          <span id="detail-status" role="status" style="align-self:center;font-size:0.9rem;"></span>
        </div>
        <section class="details__section">
          <h2 class="details__subtitle">What you will learn</h2>
          <ul class="checklist">${(course.learn || []).map((item) => `<li class="checklist__item">${escapeHtml(item)}</li>`).join('')}</ul>
        </section>
        <section class="details__section">
          <h2 class="details__subtitle">Syllabus</h2>
          <ol class="syllabus">
            ${(course.syllabus || []).map((s) => `
              <li class="syllabus__item">
                <span class="syllabus__module">${escapeHtml(s.module)}</span>
                <span class="syllabus__meta">${s.lessons} lessons · ${escapeHtml(s.duration)}</span>
              </li>`).join('')}
          </ol>
        </section>
        <section class="details__section">
          <h2 class="details__subtitle">Instructor</h2>
          <article class="instructor">
            <div class="instructor__avatar" aria-hidden="true">${escapeHtml((course.instructor?.name || 'CP').slice(0, 2).toUpperCase())}</div>
            <div class="instructor__body">
              <h3 class="instructor__name">${escapeHtml(course.instructor?.name || 'Instructor')}</h3>
              <p class="instructor__meta">${escapeHtml(course.instructor?.meta || '')}</p>
              <p class="instructor__bio">${escapeHtml(course.instructor?.bio || '')}</p>
            </div>
          </article>
        </section>
        <section class="details__section">
          <h2 class="details__subtitle">Student reviews</h2>
          ${(course.reviews || []).map((r) => `
            <article class="review">
              <header class="review__header">
                <span class="review__author">${escapeHtml(r.author)}</span>
                <span class="review__rating"><span class="rating-star" aria-hidden="true">★</span> ${escapeHtml(r.rating)}</span>
              </header>
              <p class="review__text">${escapeHtml(r.text)}</p>
            </article>`).join('') || '<p>No reviews yet.</p>'}
        </section>`;

      document.querySelector('#fav-btn')?.addEventListener('click', (e) => {
        const favs = getFavs();
        const next = favs.includes(course.id) ? favs.filter((x) => x !== course.id) : [...favs, course.id];
        localStorage.setItem(favKey, JSON.stringify(next));
        e.target.textContent = next.includes(course.id) ? 'Saved in favorites' : 'Add to favorites';
      });

      document.querySelector('#detail-like-btn')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const prev = course.likes;
        const wasLiked = isCourseLiked(course.id);
        const willLike = !wasLiked;
        const next = Math.max(0, prev + (willLike ? 1 : -1));

        course.likes = next;
        setCourseLiked(course.id, willLike);
        btn.setAttribute('aria-pressed', String(willLike));
        btn.textContent = `${willLike ? '♥' : '♡'} ${next} likes`;

        try {
          const { data } = await itemService.setLikes(course.id, next);
          course.likes = data.likes;
          btn.textContent = `${willLike ? '♥' : '♡'} ${data.likes} likes`;
        } catch {
          course.likes = prev;
          setCourseLiked(course.id, wasLiked);
          btn.setAttribute('aria-pressed', String(wasLiked));
          btn.textContent = `${wasLiked ? '♥' : '♡'} ${prev} likes`;
          const st = document.querySelector('#detail-status');
          if (st) st.textContent = 'Could not save your like.';
        }
      });
    } catch {
      detailsMain.innerHTML = '<p role="alert">Course not found or API unavailable. <a href="list.html">Back to catalog</a></p>';
    }
  }

  const router = new HashRouter(
    [{ path: '/item/:id', handler: (id) => renderCourse(id) }],
    { notFound: () => { detailsMain.innerHTML = '<p role="alert">Unknown route. <a href="list.html">Back to catalog</a></p>'; } }
  );
  router.resolve();
}

async function initFormPage() {
  const form = document.querySelector('form.apply');
  if (!form) return;

  form.setAttribute('novalidate', '');
  const draftKey = 'codepath_enrollment_draft';
  const params = new URLSearchParams(window.location.search);
  const preselectedId = Number(params.get('courseId') || 1);

  const firstFieldset = form.querySelector('fieldset');
  const courseWrap = document.createElement('div');
  courseWrap.className = 'field';
  courseWrap.style.gridColumn = '1 / -1';
  courseWrap.innerHTML = `
    <label class="field__label" for="courseId">Course</label>
    <select class="field__input" id="courseId" name="courseId" required></select>`;
  firstFieldset?.prepend(courseWrap);

  const selectEl = courseWrap.querySelector('#courseId');
  try {
    const { data: courses } = await itemService.getCourses();
    selectEl.innerHTML = courses.map((c) => `<option value="${c.id}" ${c.id === preselectedId ? 'selected' : ''}>${escapeHtml(c.title)} ($${c.price})</option>`).join('');
  } catch {
    selectEl.innerHTML = `<option value="${preselectedId}">Course #${preselectedId}</option>`;
  }

  const saved = JSON.parse(localStorage.getItem(draftKey) || 'null');
  if (saved) {
    ['name', 'email', 'phone', 'goals'].forEach((k) => {
      if (saved[k] && form.elements[k]) form.elements[k].value = saved[k];
    });
  }

  form.addEventListener('input', () => {
    const draft = {
      name: form.elements.name?.value || '',
      email: form.elements.email?.value || '',
      phone: form.elements.phone?.value || '',
      goals: form.elements.goals?.value || '',
    };
    localStorage.setItem(draftKey, JSON.stringify(draft));
  });

  const statusBox = document.createElement('p');
  statusBox.setAttribute('role', 'status');
  statusBox.style.marginTop = '1rem';
  statusBox.style.fontWeight = '600';
  form.querySelector('.apply__actions')?.append(statusBox);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    let firstInvalid = null;

    [...form.elements].filter((el) => el.name).forEach((el) => {
      const valid = el.checkValidity();
      el.setAttribute('aria-invalid', String(!valid));
      const errId = el.getAttribute('aria-describedby');
      const errEl = errId ? document.getElementById(errId) : null;
      if (errEl) errEl.hidden = valid;
      if (!valid && !firstInvalid) firstInvalid = el;
    });

    if (firstInvalid) {
      firstInvalid.focus();
      statusBox.textContent = 'Please fix highlighted fields.';
      return;
    }

    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    statusBox.textContent = 'Sending...';

    try {
      await itemService.createEnrollment({
        courseId: Number(form.elements.courseId.value),
        name: form.elements.name.value.trim(),
        email: form.elements.email.value.trim(),
        phone: form.elements.phone.value.trim(),
        level: form.elements.level.value,
        goals: form.elements.goals.value.trim(),
        terms: form.elements.terms.checked,
        createdAt: new Date().toISOString(),
      });
      localStorage.removeItem(draftKey);
      form.reset();
      statusBox.textContent = 'Enrollment sent! Your application has been saved.';
    } catch (err) {
      statusBox.textContent = err.message;
    } finally {
      submitBtn.disabled = false;
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initNav();
  initHomePage();
  initCatalogPage();
  initDetailsPage();
  initFormPage();
});