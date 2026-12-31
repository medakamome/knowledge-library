(function () {
  'use strict';

  const PAGE_SIZE = 24;
  const INITIAL_VISIBLE_TAGS = 16;
  const RECENT_DAYS = 7;
  const MAX_NEW_BADGES = 3;

  const THEME_META = {
    editorial: { label: '読み物', desc: 'Editorial（長文・読み物形式）' },
    explorable: { label: '体験型', desc: 'Explorable（インタラクティブ教材）' },
    blueprint: { label: '設計図', desc: 'Blueprint（構造・システム図解）' }
  };

  const state = {
    allArticles: [],
    categories: [],
    tags: [],
    themes: [],
    query: '',
    category: '',
    theme: '',
    selectedTags: new Set(),
    sort: 'created-desc',
    recentOnly: false,
    view: 'grid',
    showAllTags: false,
    visibleCount: PAGE_SIZE
  };

  const els = {
    totalCount: document.getElementById('total-count'),
    themeToggle: document.getElementById('theme-toggle'),
    searchInput: document.getElementById('search-input'),
    searchClear: document.getElementById('search-clear'),
    sortSelect: document.getElementById('sort-select'),
    viewGrid: document.getElementById('view-grid'),
    viewList: document.getElementById('view-list'),
    filterDrawerToggle: document.getElementById('filter-drawer-toggle'),
    activeFilterCount: document.getElementById('active-filter-count'),
    filtersBody: document.getElementById('filters-body'),
    categoryList: document.getElementById('category-list'),
    themeFilterRow: document.getElementById('theme-filter-row'),
    themeList: document.getElementById('theme-list'),
    tagFilterRow: document.getElementById('tag-filter-row'),
    tagList: document.getElementById('tag-list'),
    toggleAllTags: document.getElementById('toggle-all-tags'),
    resultCountText: document.getElementById('result-count-text'),
    recentOnlyToggle: document.getElementById('recent-only-toggle'),
    resetFilters: document.getElementById('reset-filters'),
    recentSection: document.getElementById('recent-section'),
    recentStrip: document.getElementById('recent-strip'),
    articlesContainer: document.getElementById('articles-container'),
    loadMoreWrap: document.getElementById('load-more-wrap'),
    loadMoreBtn: document.getElementById('load-more-btn'),
    emptyLibraryState: document.getElementById('empty-library-state'),
    emptySearchState: document.getElementById('empty-search-state'),
    emptyResetBtn: document.getElementById('empty-reset-btn'),
    errorState: document.getElementById('error-state'),
    errorMessage: document.getElementById('error-message')
  };

  function formatDate(iso) {
    if (!iso) return '';
    return String(iso).slice(0, 10);
  }

  function getArticleUrl(article) {
    return `./reader.html?id=${encodeURIComponent(article.id)}`;
  }

  function getArticleTimestamp(article) {
    const regTs = Date.parse(article.registeredAt || '');
    if (!Number.isNaN(regTs)) return regTs;
    const createdTs = Date.parse(article.createdAt || '');
    return Number.isNaN(createdTs) ? 0 : createdTs;
  }

  function isWithinRecentWindow(article, referenceTs) {
    const ts = Date.parse(article.createdAt || article.registeredAt || '');
    if (Number.isNaN(ts)) return false;
    const diffDays = (referenceTs - ts) / (1000 * 60 * 60 * 24);
    return diffDays <= RECENT_DAYS && diffDays >= -1;
  }

  function getNewArticleIds(articles) {
    const now = Date.now();
    const sortedByFreshness = [...articles].sort((a, b) => {
      const byCreated = (b.createdAt || '').localeCompare(a.createdAt || '', 'en');
      if (byCreated !== 0) return byCreated;
      const byReg = (b.registeredAt || '').localeCompare(a.registeredAt || '', 'en');
      if (byReg !== 0) return byReg;
      return a.id.localeCompare(b.id, 'en');
    });

    const freshIds = new Set();
    for (const article of sortedByFreshness) {
      if (freshIds.size >= MAX_NEW_BADGES) break;
      if (isWithinRecentWindow(article, now)) {
        freshIds.add(article.id);
      }
    }
    return freshIds;
  }

  function hasActiveFilters() {
    return Boolean(state.query.trim() || state.category || state.theme || state.selectedTags.size > 0 || state.recentOnly);
  }

  function syncUrlParams() {
    try {
      const params = new URLSearchParams();
      if (state.query.trim()) params.set('q', state.query.trim());
      if (state.category) params.set('category', state.category);
      if (state.theme) params.set('theme', state.theme);
      if (state.selectedTags.size > 0) params.set('tags', [...state.selectedTags].join(','));
      if (state.sort !== 'created-desc') params.set('sort', state.sort);
      if (state.recentOnly) params.set('recent', '1');
      const qs = params.toString();
      const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
      window.history.replaceState(null, '', nextUrl);
    } catch {
      // Ignore history API restrictions
    }
  }

  function restoreFromUrlParams() {
    const params = new URLSearchParams(window.location.search);
    if (params.has('q')) {
      state.query = params.get('q') || '';
      els.searchInput.value = state.query;
    }
    if (params.has('category')) {
      state.category = params.get('category') || '';
    }
    if (params.has('theme')) {
      const themeVal = (params.get('theme') || '').toLowerCase();
      if (Object.prototype.hasOwnProperty.call(THEME_META, themeVal)) {
        state.theme = themeVal;
      }
    }
    if (params.has('tags')) {
      const raw = (params.get('tags') || '').split(',').map((s) => s.trim()).filter(Boolean);
      raw.forEach((t) => state.selectedTags.add(t));
    }
    if (params.has('sort')) {
      const sortVal = params.get('sort');
      if (['created-desc', 'created-asc', 'updated-desc', 'registered-desc', 'title-asc'].includes(sortVal)) {
        state.sort = sortVal;
        els.sortSelect.value = sortVal;
      }
    }
    if (params.get('recent') === '1') {
      state.recentOnly = true;
      els.recentOnlyToggle.setAttribute('aria-pressed', 'true');
    }
  }

  function getFilteredArticles() {
    const tokens = state.query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    const now = Date.now();
    const hasNowRecent = state.allArticles.some((a) => isWithinRecentWindow(a, now));
    const latestTs = state.allArticles.reduce((max, a) => {
      const t = Date.parse(a.createdAt || a.registeredAt || '');
      return !Number.isNaN(t) && t > max ? t : max;
    }, 0);
    const recentRefTs = hasNowRecent ? now : latestTs;

    const filtered = state.allArticles.filter((article) => {
      if (state.category && article.category !== state.category) return false;
      if (state.theme && article.theme !== state.theme) return false;
      if (state.recentOnly && !isWithinRecentWindow(article, recentRefTs)) return false;

      if (state.selectedTags.size > 0) {
        const tagSet = new Set(article.tags || []);
        for (const selected of state.selectedTags) {
          if (!tagSet.has(selected)) return false;
        }
      }

      if (tokens.length > 0) {
        const themeInfo = article.theme && THEME_META[article.theme] ? THEME_META[article.theme].label : '';
        const haystack = [
          article.title || '',
          article.summary || '',
          article.category || '',
          article.theme || '',
          themeInfo,
          ...(article.tags || []),
          article.sourceAuthor || ''
        ]
          .join(' ')
          .toLowerCase();
        for (const token of tokens) {
          if (!haystack.includes(token)) return false;
        }
      }

      return true;
    });

    filtered.sort((a, b) => {
      switch (state.sort) {
        case 'created-asc':
          return (
            (a.createdAt || '').localeCompare(b.createdAt || '', 'en') ||
            (a.registeredAt || '').localeCompare(b.registeredAt || '', 'en') ||
            a.id.localeCompare(b.id, 'en')
          );
        case 'updated-desc':
          return (
            (b.updatedAt || '').localeCompare(a.updatedAt || '', 'en') ||
            (b.registeredAt || '').localeCompare(a.registeredAt || '', 'en') ||
            a.id.localeCompare(b.id, 'en')
          );
        case 'registered-desc':
          return (
            (b.registeredAt || '').localeCompare(a.registeredAt || '', 'en') ||
            a.id.localeCompare(b.id, 'en')
          );
        case 'title-asc':
          return (a.title || '').localeCompare(b.title || '', 'ja') || a.id.localeCompare(b.id, 'en');
        case 'created-desc':
        default:
          return (
            (b.createdAt || '').localeCompare(a.createdAt || '', 'en') ||
            (b.updatedAt || '').localeCompare(a.updatedAt || '', 'en') ||
            (b.registeredAt || '').localeCompare(a.registeredAt || '', 'en') ||
            a.id.localeCompare(b.id, 'en')
          );
      }
    });

    return { filtered, latestTs };
  }

  function renderCategories() {
    els.categoryList.textContent = '';

    const allBtn = createChip('すべて', state.allArticles.length, state.category === '');
    allBtn.addEventListener('click', () => {
      state.category = '';
      state.visibleCount = PAGE_SIZE;
      renderAll();
    });
    els.categoryList.appendChild(allBtn);

    for (const cat of state.categories) {
      const btn = createChip(cat.name, cat.count, state.category === cat.name);
      btn.addEventListener('click', () => {
        state.category = state.category === cat.name ? '' : cat.name;
        state.visibleCount = PAGE_SIZE;
        renderAll();
      });
      els.categoryList.appendChild(btn);
    }
  }

  function renderThemes() {
    els.themeList.textContent = '';
    if (state.themes.length < 2) {
      els.themeFilterRow.hidden = true;
      return;
    }
    els.themeFilterRow.hidden = false;

    const allBtn = createChip('すべて', state.allArticles.length, state.theme === '');
    allBtn.addEventListener('click', () => {
      state.theme = '';
      state.visibleCount = PAGE_SIZE;
      renderAll();
    });
    els.themeList.appendChild(allBtn);

    for (const item of state.themes) {
      const meta = THEME_META[item.name];
      const label = meta ? meta.label : item.name;
      const btn = createChip(label, item.count, state.theme === item.name);
      if (meta) btn.title = meta.desc;
      btn.addEventListener('click', () => {
        state.theme = state.theme === item.name ? '' : item.name;
        state.visibleCount = PAGE_SIZE;
        renderAll();
      });
      els.themeList.appendChild(btn);
    }
  }

  function renderTags() {
    els.tagList.textContent = '';
    if (state.tags.length === 0) {
      els.tagFilterRow.hidden = true;
      return;
    }
    els.tagFilterRow.hidden = false;

    const visibleTags = state.showAllTags ? state.tags : state.tags.slice(0, INITIAL_VISIBLE_TAGS);
    for (const tag of visibleTags) {
      const isActive = state.selectedTags.has(tag.name);
      const btn = createChip(`#${tag.name}`, tag.count, isActive);
      btn.addEventListener('click', () => {
        if (state.selectedTags.has(tag.name)) {
          state.selectedTags.delete(tag.name);
        } else {
          state.selectedTags.add(tag.name);
        }
        state.visibleCount = PAGE_SIZE;
        renderAll();
      });
      els.tagList.appendChild(btn);
    }

    if (state.tags.length > INITIAL_VISIBLE_TAGS) {
      els.toggleAllTags.hidden = false;
      els.toggleAllTags.textContent = state.showAllTags
        ? 'タグを折りたたむ'
        : `すべてのタグを表示（残り ${state.tags.length - INITIAL_VISIBLE_TAGS} 件）`;
    } else {
      els.toggleAllTags.hidden = true;
    }
  }

  function createChip(label, count, active) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = active ? 'chip is-active' : 'chip';
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');

    const textSpan = document.createElement('span');
    textSpan.textContent = label;
    btn.appendChild(textSpan);

    const countSpan = document.createElement('span');
    countSpan.className = 'chip-count';
    countSpan.textContent = String(count);
    btn.appendChild(countSpan);

    return btn;
  }

  function renderRecentStrip(latestTs) {
    if (state.allArticles.length === 0 || hasActiveFilters()) {
      els.recentSection.hidden = true;
      return;
    }

    const recent = [...state.allArticles]
      .sort((a, b) => (b.registeredAt || b.createdAt || '').localeCompare(a.registeredAt || a.createdAt || '', 'en'))
      .slice(0, 3);

    if (recent.length === 0) {
      els.recentSection.hidden = true;
      return;
    }

    els.recentSection.hidden = false;
    els.recentStrip.textContent = '';

    for (const article of recent) {
      const link = document.createElement('a');
      link.className = 'recent-card';
      link.href = getArticleUrl(article);

      const top = document.createElement('div');
      top.className = 'recent-card-top';

      const cat = document.createElement('span');
      cat.textContent = article.category;
      top.appendChild(cat);

      const date = document.createElement('span');
      date.className = 'article-date';
      date.textContent = formatDate(article.createdAt);
      top.appendChild(date);

      const title = document.createElement('h3');
      title.className = 'recent-card-title';
      title.textContent = article.title;

      link.appendChild(top);
      link.appendChild(title);
      els.recentStrip.appendChild(link);
    }
  }

  function renderArticleCard(article, isNew) {
    const card = document.createElement('article');
    card.className = 'article-card';

    const header = document.createElement('div');
    header.className = 'article-card-header';

    const badges = document.createElement('div');
    badges.className = 'badge-row';

    const catBadge = document.createElement('button');
    catBadge.type = 'button';
    catBadge.className = 'category-badge';
    catBadge.textContent = article.category;
    catBadge.title = `カテゴリ「${article.category}」で絞り込む`;
    catBadge.addEventListener('click', () => {
      state.category = state.category === article.category ? '' : article.category;
      state.visibleCount = PAGE_SIZE;
      renderAll();
    });
    badges.appendChild(catBadge);

    if (article.theme && THEME_META[article.theme]) {
      const themeMeta = THEME_META[article.theme];
      const themeBadge = document.createElement('button');
      themeBadge.type = 'button';
      themeBadge.className = `theme-badge theme-${article.theme}`;
      themeBadge.textContent = themeMeta.label;
      themeBadge.title = `${themeMeta.desc}で絞り込む`;
      themeBadge.addEventListener('click', () => {
        state.theme = state.theme === article.theme ? '' : article.theme;
        state.visibleCount = PAGE_SIZE;
        renderAll();
      });
      badges.appendChild(themeBadge);
    }

    if (isNew) {
      const newBadge = document.createElement('span');
      newBadge.className = 'new-badge';
      newBadge.textContent = 'NEW';
      badges.appendChild(newBadge);
    }

    const dateEl = document.createElement('time');
    dateEl.className = 'article-date';
    dateEl.dateTime = article.createdAt;
    dateEl.textContent = formatDate(article.createdAt);
    if (article.updatedAt && formatDate(article.updatedAt) !== formatDate(article.createdAt)) {
      dateEl.title = `更新日: ${formatDate(article.updatedAt)}`;
    }

    header.appendChild(badges);
    header.appendChild(dateEl);

    const titleEl = document.createElement('h2');
    titleEl.className = 'article-title';
    const titleLink = document.createElement('a');
    titleLink.href = getArticleUrl(article);
    titleLink.textContent = article.title;
    titleEl.appendChild(titleLink);

    const summaryEl = document.createElement('p');
    summaryEl.className = 'article-summary';
    summaryEl.textContent = article.summary;

    const footer = document.createElement('div');
    footer.className = 'article-footer';

    const tagsWrap = document.createElement('div');
    tagsWrap.className = 'article-tags';
    for (const tag of (article.tags || []).slice(0, 5)) {
      const tagBtn = document.createElement('button');
      tagBtn.type = 'button';
      tagBtn.className = 'tag-pill';
      tagBtn.textContent = `#${tag}`;
      tagBtn.addEventListener('click', () => {
        if (state.selectedTags.has(tag)) {
          state.selectedTags.delete(tag);
        } else {
          state.selectedTags.add(tag);
        }
        state.visibleCount = PAGE_SIZE;
        renderAll();
      });
      tagsWrap.appendChild(tagBtn);
    }

    const linksWrap = document.createElement('div');
    linksWrap.className = 'article-links';

    if (article.sourceUrl) {
      const srcLink = document.createElement('a');
      srcLink.className = 'source-link';
      srcLink.href = article.sourceUrl;
      srcLink.target = '_blank';
      srcLink.rel = 'noopener noreferrer';
      srcLink.textContent = '出典';
      linksWrap.appendChild(srcLink);
    }

    const readLink = document.createElement('a');
    readLink.className = 'read-link';
    readLink.href = getArticleUrl(article);
    readLink.textContent = '読む →';
    linksWrap.appendChild(readLink);

    footer.appendChild(tagsWrap);
    footer.appendChild(linksWrap);

    card.appendChild(header);
    card.appendChild(titleEl);
    card.appendChild(summaryEl);
    card.appendChild(footer);

    return card;
  }

  function renderAll() {
    syncUrlParams();
    renderCategories();
    renderThemes();
    renderTags();

    els.searchClear.hidden = state.query.length === 0;
    els.resetFilters.hidden = !hasActiveFilters();

    const activeCount = (state.category ? 1 : 0) + (state.theme ? 1 : 0) + state.selectedTags.size;
    els.activeFilterCount.hidden = activeCount === 0;
    els.activeFilterCount.textContent = String(activeCount);

    els.totalCount.textContent = String(state.allArticles.length);

    const { filtered, latestTs } = getFilteredArticles();
    const newIds = getNewArticleIds(state.allArticles);
    renderRecentStrip(latestTs);

    els.articlesContainer.textContent = '';
    els.articlesContainer.classList.toggle('is-list', state.view === 'list');
    els.emptyLibraryState.hidden = true;
    els.emptySearchState.hidden = true;
    els.loadMoreWrap.hidden = true;

    if (state.allArticles.length === 0) {
      els.resultCountText.textContent = '0 件のコンテンツ';
      els.emptyLibraryState.hidden = false;
      return;
    }

    if (filtered.length === 0) {
      els.resultCountText.textContent = `0 件を表示（全 ${state.allArticles.length} 件中）`;
      els.emptySearchState.hidden = false;
      return;
    }

    els.resultCountText.textContent = hasActiveFilters()
      ? `${filtered.length} 件を表示（全 ${state.allArticles.length} 件中）`
      : `全 ${filtered.length} 件のコンテンツ`;

    const slice = filtered.slice(0, state.visibleCount);
    const fragment = document.createDocumentFragment();
    for (const article of slice) {
      fragment.appendChild(renderArticleCard(article, newIds.has(article.id)));
    }
    els.articlesContainer.appendChild(fragment);

    if (filtered.length > state.visibleCount) {
      els.loadMoreWrap.hidden = false;
      els.loadMoreBtn.textContent = `さらに表示（残り ${filtered.length - state.visibleCount} 件）`;
    }
  }

  function resetAllFilters() {
    state.query = '';
    state.category = '';
    state.theme = '';
    state.selectedTags.clear();
    state.recentOnly = false;
    state.visibleCount = PAGE_SIZE;
    els.searchInput.value = '';
    els.recentOnlyToggle.setAttribute('aria-pressed', 'false');
    renderAll();
  }

  function bindEvents() {
    els.themeToggle.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
      const next = current === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      try {
        localStorage.setItem('kl-theme', next);
      } catch {}
    });

    let debounceTimer = null;
    els.searchInput.addEventListener('input', (e) => {
      const val = e.target.value;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        state.query = val;
        state.visibleCount = PAGE_SIZE;
        renderAll();
      }, 100);
    });

    els.searchClear.addEventListener('click', () => {
      state.query = '';
      els.searchInput.value = '';
      state.visibleCount = PAGE_SIZE;
      renderAll();
      els.searchInput.focus();
    });

    els.sortSelect.addEventListener('change', (e) => {
      state.sort = e.target.value;
      state.visibleCount = PAGE_SIZE;
      renderAll();
    });

    els.viewGrid.addEventListener('click', () => {
      state.view = 'grid';
      els.viewGrid.classList.add('is-active');
      els.viewGrid.setAttribute('aria-pressed', 'true');
      els.viewList.classList.remove('is-active');
      els.viewList.setAttribute('aria-pressed', 'false');
      try { localStorage.setItem('kl-view', 'grid'); } catch {}
      renderAll();
    });

    els.viewList.addEventListener('click', () => {
      state.view = 'list';
      els.viewList.classList.add('is-active');
      els.viewList.setAttribute('aria-pressed', 'true');
      els.viewGrid.classList.remove('is-active');
      els.viewGrid.setAttribute('aria-pressed', 'false');
      try { localStorage.setItem('kl-view', 'list'); } catch {}
      renderAll();
    });

    els.filterDrawerToggle.addEventListener('click', () => {
      const isOpen = els.filtersBody.classList.toggle('is-open');
      els.filterDrawerToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });

    els.toggleAllTags.addEventListener('click', () => {
      state.showAllTags = !state.showAllTags;
      renderTags();
    });

    els.recentOnlyToggle.addEventListener('click', () => {
      state.recentOnly = !state.recentOnly;
      els.recentOnlyToggle.setAttribute('aria-pressed', state.recentOnly ? 'true' : 'false');
      state.visibleCount = PAGE_SIZE;
      renderAll();
    });

    els.resetFilters.addEventListener('click', resetAllFilters);
    els.emptyResetBtn.addEventListener('click', resetAllFilters);

    els.loadMoreBtn.addEventListener('click', () => {
      state.visibleCount += PAGE_SIZE;
      renderAll();
    });

    // Keyboard shortcut: "/" to focus search
    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && document.activeElement !== els.searchInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const tag = (document.activeElement && document.activeElement.tagName) || '';
        if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
          e.preventDefault();
          els.searchInput.focus();
        }
      } else if (e.key === 'Escape' && document.activeElement === els.searchInput) {
        els.searchInput.blur();
      }
    });
  }

  async function init() {
    try {
      const savedView = localStorage.getItem('kl-view');
      if (savedView === 'list') {
        state.view = 'list';
        els.viewList.classList.add('is-active');
        els.viewList.setAttribute('aria-pressed', 'true');
        els.viewGrid.classList.remove('is-active');
        els.viewGrid.setAttribute('aria-pressed', 'false');
      }
    } catch {}

    restoreFromUrlParams();
    bindEvents();

    try {
      const res = await fetch('./articles.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      state.allArticles = Array.isArray(data.articles) ? data.articles : [];
      state.categories = Array.isArray(data.categories) ? data.categories : [];
      state.tags = Array.isArray(data.tags) ? data.tags : [];

      const themeCounts = new Map();
      for (const article of state.allArticles) {
        if (article.theme && THEME_META[article.theme]) {
          themeCounts.set(article.theme, (themeCounts.get(article.theme) || 0) + 1);
        }
      }
      state.themes = ['editorial', 'explorable', 'blueprint']
        .filter((name) => themeCounts.has(name))
        .map((name) => ({ name, count: themeCounts.get(name) }));

      renderAll();
    } catch (err) {
      els.resultCountText.textContent = '読み込みエラー';
      els.errorState.hidden = false;
      els.errorMessage.textContent = `articles.json の読み込みに失敗しました（${err.message}）。`;
    }
  }

  init();
})();
