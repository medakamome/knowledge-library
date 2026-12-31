(function () {
  'use strict';

  const els = {
    backLink: document.getElementById('back-link'),
    articleCategory: document.getElementById('article-category'),
    articleTitle: document.getElementById('article-title'),
    relatedToggle: document.getElementById('related-toggle'),
    relatedCount: document.getElementById('related-count'),
    relatedBackdrop: document.getElementById('related-backdrop'),
    relatedPanel: document.getElementById('related-panel'),
    relatedClose: document.getElementById('related-close'),
    relatedList: document.getElementById('related-list'),
    sourceLink: document.getElementById('source-link'),
    rawLink: document.getElementById('raw-link'),
    themeToggle: document.getElementById('theme-toggle'),
    readerLoading: document.getElementById('reader-loading'),
    readerError: document.getElementById('reader-error'),
    errorTitle: document.getElementById('error-title'),
    errorDesc: document.getElementById('error-desc'),
    articleFrame: document.getElementById('article-frame')
  };

  function showError(title, desc) {
    els.readerLoading.hidden = true;
    els.articleFrame.hidden = true;
    els.readerError.hidden = false;
    els.articleTitle.textContent = title;
    els.errorTitle.textContent = title;
    els.errorDesc.textContent = desc;
    document.title = `${title} — Knowledge Library`;
  }

  function setRelatedOpen(open) {
    els.relatedPanel.hidden = !open;
    els.relatedBackdrop.hidden = !open;
    els.relatedToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function computeRelatedArticles(current, allArticles) {
    const currentTags = new Set(current.tags || []);
    const scored = [];

    for (const candidate of allArticles) {
      if (candidate.id === current.id) continue;
      const sharedTags = (candidate.tags || []).filter((t) => currentTags.has(t));
      const sameCategory = candidate.category === current.category;
      const score = sharedTags.length * 3 + (sameCategory ? 2 : 0);
      if (score > 0) {
        scored.push({ article: candidate, sharedTags, sameCategory, score });
      }
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return (b.article.createdAt || '').localeCompare(a.article.createdAt || '', 'en') ||
        (b.article.registeredAt || '').localeCompare(a.article.registeredAt || '', 'en');
    });

    return scored.slice(0, 5);
  }

  function renderRelatedList(relatedItems) {
    els.relatedList.textContent = '';
    if (relatedItems.length === 0) {
      els.relatedToggle.hidden = true;
      return;
    }

    els.relatedToggle.hidden = false;
    els.relatedCount.textContent = String(relatedItems.length);

    for (const item of relatedItems) {
      const a = document.createElement('a');
      a.className = 'related-item';
      a.href = `./reader.html?id=${encodeURIComponent(item.article.id)}`;

      const meta = document.createElement('div');
      meta.className = 'related-item-meta';

      const cat = document.createElement('span');
      cat.className = 'related-item-cat';
      cat.textContent = item.article.category;
      meta.appendChild(cat);

      const date = document.createElement('span');
      date.textContent = String(item.article.createdAt || '').slice(0, 10);
      meta.appendChild(date);

      const title = document.createElement('p');
      title.className = 'related-item-title';
      title.textContent = item.article.title;

      a.appendChild(meta);
      a.appendChild(title);

      if (item.sharedTags.length > 0) {
        const tags = document.createElement('div');
        tags.className = 'related-item-tags';
        for (const tag of item.sharedTags.slice(0, 4)) {
          const span = document.createElement('span');
          span.className = 'related-tag-match';
          span.textContent = `#${tag}`;
          tags.appendChild(span);
        }
        a.appendChild(tags);
      }

      els.relatedList.appendChild(a);
    }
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

    els.relatedToggle.addEventListener('click', () => {
      const isOpen = els.relatedToggle.getAttribute('aria-expanded') === 'true';
      setRelatedOpen(!isOpen);
    });

    els.relatedClose.addEventListener('click', () => setRelatedOpen(false));
    els.relatedBackdrop.addEventListener('click', () => setRelatedOpen(false));

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        setRelatedOpen(false);
      }
    });

    // Preserve portal filter/search state when navigating back from the portal
    els.backLink.addEventListener('click', (e) => {
      try {
        if (document.referrer) {
          const refUrl = new URL(document.referrer);
          const isSameOrigin = refUrl.origin === window.location.origin;
          const isPortalPath =
            refUrl.pathname === '/' ||
            refUrl.pathname.endsWith('/index.html') ||
            refUrl.pathname === window.location.pathname.replace(/reader\.html$/, '');
          if (isSameOrigin && isPortalPath && window.history.length > 1) {
            e.preventDefault();
            window.history.back();
          }
        }
      } catch {
        // Fallback to normal ./ navigation
      }
    });
  }

  async function init() {
    bindEvents();

    const params = new URLSearchParams(window.location.search);
    const id = (params.get('id') || '').trim();
    if (!id) {
      showError('記事が指定されていません', 'トップページから閲覧したいコンテンツを選択してください。');
      return;
    }

    try {
      const res = await fetch('./articles.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const articles = Array.isArray(data.articles) ? data.articles : [];
      const article = articles.find((a) => a.id === id);

      if (!article) {
        showError('記事が見つかりませんでした', `ID「${id}」に一致するコンテンツは登録されていません。`);
        return;
      }

      document.title = `${article.title} — Knowledge Library`;
      els.articleTitle.textContent = article.title;
      els.articleTitle.title = article.title;

      els.articleCategory.textContent = article.category;
      els.articleCategory.href = `./?category=${encodeURIComponent(article.category)}`;
      els.articleCategory.hidden = false;

      if (article.sourceUrl) {
        els.sourceLink.href = article.sourceUrl;
        els.sourceLink.hidden = false;
      }

      const rawPath = `./${article.path}`;
      els.rawLink.href = rawPath;
      els.rawLink.hidden = false;

      const related = computeRelatedArticles(article, articles);
      renderRelatedList(related);

      els.articleFrame.addEventListener('load', () => {
        els.readerLoading.hidden = true;
        els.articleFrame.hidden = false;
      }, { once: true });

      els.articleFrame.src = rawPath;
    } catch (err) {
      showError('読み込みエラー', `インデックスの取得に失敗しました（${err.message}）。`);
    }
  }

  init();
})();
