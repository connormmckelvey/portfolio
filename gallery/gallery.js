(function (global) {
  'use strict';

  const DEFAULT_ASSET_RESOLVER = (path) => String(path || '').trim();

  const normalizeCategory = (value) => {
    const normalized = String(value || '').trim().toLowerCase();
    if (normalized === 'social' || normalized === 'blog' || normalized === 'social/blog') {
      return 'social';
    }
    return 'technical';
  };

  const normalizeTags = (value) => {
    if (Array.isArray(value)) {
      return value.map((tag) => String(tag || '').trim()).filter(Boolean);
    }
    return String(value || '')
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean);
  };

  const sanitizeLinkUrl = (raw) => {
    const val = String(raw || '').trim();
    if (!val) return '';
    if (/^(https?:\/\/|mailto:|tel:|\/|#)/i.test(val)) return val;
    return `https://${val}`;
  };

  const isVideoProject = (project) => {
    const mediaType = String(project?.mediaType || '').toLowerCase();
    const mediaSrc = String(project?.mediaSrc || '');
    return mediaType === 'video' || /\.(mp4|webm|mov)$/i.test(mediaSrc);
  };

  const normalizeProject = (raw = {}) => {
    const mediaType = isVideoProject(raw) ? 'video' : 'image';
    return {
      id: String(raw.id || '').trim(),
      title: String(raw.title || '').trim(),
      kicker: String(raw.kicker || '').trim(),
      date: String(raw.date || '').trim(),
      description: String(raw.description || '').trim(),
      link: sanitizeLinkUrl(raw.link || raw.url || ''),
      linkLabel: String(raw.linkLabel || '').trim(),
      category: normalizeCategory(raw.category),
      mediaType,
      mediaSrc: String(raw.mediaSrc || '').trim(),
      posterSrc: String(raw.posterSrc || '').trim(),
      tags: normalizeTags(raw.tags)
    };
  };

  const dedupeProjects = (projects) => {
    if (!Array.isArray(projects)) return [];
    const seen = new Set();
    const result = [];
    for (const raw of projects) {
      if (!raw || typeof raw !== 'object') continue;
      const item = normalizeProject(raw);
      const key = item.id || item.mediaSrc;
      if (!key || seen.has(key)) continue;
      seen.add(key);
      if (item.mediaSrc) seen.add(item.mediaSrc);
      result.push(item);
    }
    return result;
  };

  const getProjectCapabilities = (rawProject) => {
    const p = normalizeProject(rawProject);
    const hasFrontMeta = Boolean(p.title || p.kicker || p.date);
    const hasDetails = Boolean(p.description || p.tags.length);
    const hasLink = Boolean(p.link);
    const hasAnyInfo = hasFrontMeta || hasDetails || hasLink;
    return {
      hasFrontMeta,
      hasDetails,
      hasLink,
      hasAnyInfo
    };
  };

  const createMediaElement = (project, { resolveAssetPath = DEFAULT_ASSET_RESOLVER, eager = false, removeOnError = false } = {}) => {
    const mediaSrc = resolveAssetPath(project.mediaSrc);
    const posterSrc = resolveAssetPath(project.posterSrc);

    if (project.mediaType === 'video') {
      const video = document.createElement('video');
      video.className = 'project-img';
      video.autoplay = true;
      video.loop = true;
      video.muted = true;
      video.playsInline = true;
      video.preload = 'metadata';
      if (posterSrc) video.poster = posterSrc;

      if (mediaSrc) {
        const source = document.createElement('source');
        source.src = mediaSrc;
        source.type = mediaSrc.toLowerCase().endsWith('.webm') ? 'video/webm' : 'video/mp4';
        video.append(source);
      }

      const fallback = document.createElement('img');
      fallback.src = posterSrc || mediaSrc;
      fallback.alt = project.title || 'Gallery video';
      fallback.className = 'project-img';
      fallback.loading = 'lazy';
      fallback.decoding = 'async';
      video.append(fallback);
      return video;
    }

    const img = document.createElement('img');
    img.className = 'project-img';
    img.src = mediaSrc;
    img.alt = project.title || 'Gallery image';
    img.loading = eager ? 'eager' : 'lazy';
    if (eager) img.setAttribute('fetchpriority', 'high');
    img.decoding = 'async';
    if (removeOnError) {
      img.addEventListener('error', () => {
        img.closest('.project-card')?.remove();
      });
    }
    return img;
  };

  const createProjectCardElement = (rawProject, options = {}) => {
    const {
      resolveAssetPath = DEFAULT_ASSET_RESOLVER,
      eager = false,
      removeOnError = false,
      isPreview = false,
      previewHover = false,
      onSurfaceClick = null
    } = options;

    const p = normalizeProject(rawProject);
    const caps = getProjectCapabilities(p);

    const card = document.createElement('article');
    card.className = 'project-card';
    if (isPreview) card.classList.add('admin-preview-card');
    if (isPreview && previewHover) card.classList.add('is-hovered');

    card.dataset.category = p.category;
    if (p.id) card.dataset.projectId = p.id;
    card.dataset.cardMode = 'lightbox';

    card.append(createMediaElement(p, { resolveAssetPath, eager, removeOnError }));

    // Full-tile click button (kept separate from <a> link so interactive elements never nest)
    const surfaceBtn = document.createElement('button');
    surfaceBtn.type = 'button';
    surfaceBtn.className = 'project-card-surface';
    surfaceBtn.setAttribute('aria-label', `Expand ${p.title || 'photo'}`);
    if (typeof onSurfaceClick === 'function') {
      surfaceBtn.addEventListener('click', (e) => onSurfaceClick(e, p, card, caps));
    }
    card.append(surfaceBtn);

    // Direct outbound link pill on the front face
    if (caps.hasLink) {
      const frontLink = document.createElement('a');
      frontLink.className = 'project-front-link';
      frontLink.href = p.link;
      frontLink.target = '_blank';
      frontLink.rel = 'noopener noreferrer';
      const label = p.linkLabel || 'view';
      frontLink.textContent = `${label} ↗`;
      frontLink.setAttribute('aria-label', `${label}${p.title ? ` (${p.title})` : ''} — opens in new tab`);
      card.append(frontLink);
    }

    // Front slide-up overlay (only when kicker, date, or title exist)
    if (caps.hasFrontMeta) {
      const overlay = document.createElement('div');
      overlay.className = 'project-overlay';

      if (p.kicker || p.date) {
        const meta = document.createElement('div');
        meta.className = 'project-overlay-meta';

        if (p.kicker) {
          const kickerEl = document.createElement('p');
          kickerEl.className = 'project-kicker';
          kickerEl.textContent = p.kicker;
          meta.append(kickerEl);
        }

        if (p.date) {
          const dateEl = document.createElement('span');
          dateEl.className = 'project-date';
          dateEl.textContent = p.date;
          meta.append(dateEl);
        }

        overlay.append(meta);
      }

      if (p.title) {
        const titleEl = document.createElement('h2');
        titleEl.className = 'project-title';
        titleEl.textContent = p.title;
        overlay.append(titleEl);
      }

      card.append(overlay);
    }

    return card;
  };

  // Singleton Lightbox shared across page
  let lightboxState = null;

  const ensureLightbox = () => {
    if (lightboxState) return lightboxState;

    const existing = document.querySelector('[data-gallery-lightbox]');
    if (existing) {
      lightboxState = { root: existing };
      return lightboxState;
    }

    const root = document.createElement('div');
    root.className = 'gallery-lightbox';
    root.setAttribute('data-gallery-lightbox', '');
    root.hidden = true;

    root.innerHTML = `
      <div class="gallery-lightbox-dialog" role="dialog" aria-modal="true" aria-label="Gallery media viewer">
        <div class="gallery-lightbox-topbar">
          <div class="gallery-lightbox-nav">
            <button type="button" class="gallery-lightbox-btn" data-lb-prev aria-label="Previous item">← prev</button>
            <button type="button" class="gallery-lightbox-btn" data-lb-next aria-label="Next item">next →</button>
            <button type="button" class="gallery-lightbox-btn" data-lb-close aria-label="Close viewer">close ×</button>
          </div>
        </div>
        <div class="gallery-lightbox-stage" data-lb-stage></div>
        <div class="gallery-lightbox-info" data-lb-info hidden>
          <div class="gallery-lightbox-info-head" data-lb-head>
            <h3 class="gallery-lightbox-title" data-lb-title></h3>
            <span class="gallery-lightbox-kicker" data-lb-kicker></span>
          </div>
          <p class="gallery-lightbox-desc" data-lb-desc></p>
          <div class="gallery-lightbox-foot" data-lb-foot>
            <span class="gallery-lightbox-tags" data-lb-tags></span>
            <a class="gallery-lightbox-link" data-lb-link target="_blank" rel="noopener noreferrer"></a>
          </div>
        </div>
      </div>
    `;

    document.body.append(root);

    const state = {
      root,
      stage: root.querySelector('[data-lb-stage]'),
      info: root.querySelector('[data-lb-info]'),
      head: root.querySelector('[data-lb-head]'),
      title: root.querySelector('[data-lb-title]'),
      kicker: root.querySelector('[data-lb-kicker]'),
      desc: root.querySelector('[data-lb-desc]'),
      foot: root.querySelector('[data-lb-foot]'),
      tags: root.querySelector('[data-lb-tags]'),
      link: root.querySelector('[data-lb-link]'),
      prevBtn: root.querySelector('[data-lb-prev]'),
      nextBtn: root.querySelector('[data-lb-next]'),
      closeBtn: root.querySelector('[data-lb-close]'),
      items: [],
      index: 0,
      resolveAssetPath: DEFAULT_ASSET_RESOLVER
    };

    const renderLightboxItem = () => {
      const item = state.items[state.index];
      if (!item) return;

      state.prevBtn.disabled = state.items.length <= 1;
      state.nextBtn.disabled = state.items.length <= 1;

      const mediaSrc = state.resolveAssetPath(item.mediaSrc);
      const posterSrc = state.resolveAssetPath(item.posterSrc);
      state.stage.replaceChildren();

      if (item.mediaType === 'video') {
        const video = document.createElement('video');
        video.className = 'gallery-lightbox-media';
        video.controls = true;
        video.autoplay = true;
        video.loop = true;
        video.playsInline = true;
        if (posterSrc) video.poster = posterSrc;
        if (mediaSrc) {
          const source = document.createElement('source');
          source.src = mediaSrc;
          source.type = mediaSrc.toLowerCase().endsWith('.webm') ? 'video/webm' : 'video/mp4';
          video.append(source);
        }
        state.stage.append(video);
      } else {
        const img = document.createElement('img');
        img.className = 'gallery-lightbox-media';
        img.src = mediaSrc;
        img.alt = item.title || 'Gallery photo';
        state.stage.append(img);
      }

      const caps = getProjectCapabilities(item);
      if (!caps.hasAnyInfo) {
        state.info.hidden = true;
      } else {
        state.info.hidden = false;
        const kickerDate = [item.kicker, item.date].filter(Boolean).join(' · ');
        state.title.textContent = item.title || '';
        state.title.hidden = !item.title;
        state.kicker.textContent = kickerDate;
        state.kicker.hidden = !kickerDate;
        state.head.hidden = !item.title && !kickerDate;

        state.desc.textContent = item.description || '';
        state.desc.hidden = !item.description;

        state.tags.textContent = item.tags.length ? item.tags.join(' · ') : '';
        state.tags.hidden = !item.tags.length;

        if (item.link) {
          state.link.href = item.link;
          state.link.textContent = `${item.linkLabel || 'visit project'} ↗`;
          state.link.hidden = false;
        } else {
          state.link.removeAttribute('href');
          state.link.hidden = true;
        }

        state.foot.hidden = !item.tags.length && !item.link;
      }
    };

    const close = () => {
      root.hidden = true;
      document.body.style.overflow = '';
      state.stage.replaceChildren();
    };

    const step = (delta) => {
      if (state.items.length <= 1) return;
      state.index = (state.index + delta + state.items.length) % state.items.length;
      renderLightboxItem();
    };

    state.prevBtn.addEventListener('click', () => step(-1));
    state.nextBtn.addEventListener('click', () => step(1));
    state.closeBtn.addEventListener('click', close);
    root.addEventListener('click', (e) => {
      if (e.target === root) close();
    });

    global.addEventListener('keydown', (e) => {
      if (root.hidden) return;
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowLeft') step(-1);
      if (e.key === 'ArrowRight') step(1);
    });

    state.open = (items, index = 0, resolveAssetPath = DEFAULT_ASSET_RESOLVER) => {
      state.items = items;
      state.index = Math.max(0, Math.min(index, items.length - 1));
      state.resolveAssetPath = resolveAssetPath;
      renderLightboxItem();
      root.hidden = false;
      document.body.style.overflow = 'hidden';
      state.closeBtn.focus();
    };

    lightboxState = state;
    return state;
  };

  const openLightbox = (items, index = 0, resolveAssetPath = DEFAULT_ASSET_RESOLVER) => {
    const lb = ensureLightbox();
    lb.open(items, index, resolveAssetPath);
  };

  const extractProjectFromCard = (card) => {
    const img = card.querySelector('img.project-img');
    const video = card.querySelector('video.project-img');
    const source = video?.querySelector('source');
    const linkEl = card.querySelector('.project-front-link');
    return normalizeProject({
      id: card.dataset.projectId || '',
      title: card.querySelector('.project-title')?.textContent || img?.alt || '',
      kicker: card.querySelector('.project-kicker')?.textContent || '',
      date: card.querySelector('.project-date')?.textContent || '',
      description: card.dataset.description || '',
      link: linkEl?.getAttribute('href') || card.dataset.link || '',
      linkLabel: card.dataset.linkLabel || '',
      category: card.dataset.category || 'technical',
      mediaType: video ? 'video' : 'image',
      mediaSrc: source?.getAttribute('src') || img?.getAttribute('src') || '',
      posterSrc: video?.getAttribute('poster') || '',
      tags: card.dataset.tags || ''
    });
  };

  const mountPortfolioGallery = ({
    containerSelector = '#projects',
    jsonUrl = 'gallery/projects.json',
    defaultCategory = 'technical',
    resolveAssetPath = DEFAULT_ASSET_RESOLVER
  } = {}) => {
    const container = document.querySelector(containerSelector);
    if (!container) return null;

    const grid = container.querySelector('.projects-grid');
    if (!grid) return null;

    let activeCategory = defaultCategory;
    let currentProjects = [];

    const getVisibleProjects = () => {
      if (activeCategory === 'all') return currentProjects;
      return currentProjects.filter((p) => p.category === activeCategory);
    };

    const applyCategoryFilter = () => {
      container.querySelectorAll('[data-category-toggle]').forEach((btn) => {
        const rawCat = String(btn.dataset.categoryToggle || '').trim().toLowerCase();
        const btnCat = rawCat === 'all' ? 'all' : normalizeCategory(rawCat);
        const isActive = btnCat === activeCategory;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      });

      let visibleCount = 0;
      grid.querySelectorAll('.project-card').forEach((card) => {
        const cardCategory = normalizeCategory(card.dataset.category);
        const visible = activeCategory === 'all' || cardCategory === activeCategory;
        card.hidden = !visible;
        if (visible) visibleCount += 1;
      });

      let emptyEl = grid.querySelector('.gallery-empty-state');
      if (visibleCount === 0) {
        if (!emptyEl) {
          emptyEl = document.createElement('div');
          emptyEl.className = 'gallery-empty-state';
          emptyEl.textContent = 'No entries in this category yet.';
          grid.append(emptyEl);
        }
        emptyEl.hidden = false;
      } else if (emptyEl) {
        emptyEl.hidden = true;
      }
    };

    const renderProjects = (projects) => {
      currentProjects = dedupeProjects(projects);
      const fragment = document.createDocumentFragment();

      currentProjects.forEach((project, idx) => {
        const card = createProjectCardElement(project, {
          resolveAssetPath,
          eager: idx < 3,
          removeOnError: true,
          onSurfaceClick: (_e, clickedProject) => {
            const visibleItems = getVisibleProjects();
            const lbIdx = visibleItems.findIndex((item) => item.id === clickedProject.id);
            openLightbox(visibleItems, lbIdx >= 0 ? lbIdx : 0, resolveAssetPath);
          }
        });
        card.dataset.managed = 'true';
        fragment.append(card);
      });

      grid.replaceChildren(fragment);
      applyCategoryFilter();
    };

    // Wire category toggles & static fallback card expansion
    if (container.dataset.galleryInit !== 'true') {
      container.dataset.galleryInit = 'true';

      container.addEventListener('click', (e) => {
        const toggleBtn = e.target.closest('[data-category-toggle]');
        if (toggleBtn) {
          const rawCat = String(toggleBtn.dataset.categoryToggle || '').trim().toLowerCase();
          activeCategory = rawCat === 'all' ? 'all' : normalizeCategory(rawCat);
          applyCategoryFilter();
          return;
        }

        const card = e.target.closest('.project-card');
        if (!card || card.dataset.managed === 'true') return;
        if (e.target.closest('.project-card-surface')) {
          const visibleCards = Array.from(grid.querySelectorAll('.project-card')).filter((c) => !c.hidden);
          const visibleItems = visibleCards.map(extractProjectFromCard);
          const idx = visibleCards.indexOf(card);
          openLightbox(visibleItems, idx >= 0 ? idx : 0, resolveAssetPath);
        }
      });
    }

    // Filter any static fallback cards immediately before JSON fetch resolves
    applyCategoryFilter();

    const load = async () => {
      try {
        const sep = jsonUrl.includes('?') ? '&' : '?';
        const res = await fetch(`${jsonUrl}${sep}v=${Date.now()}`);
        if (!res.ok) return;
        const data = await res.json();
        if (!Array.isArray(data) || !data.length) return;
        renderProjects(data);
      } catch {
        // Keep fallback cards if fetch fails
        applyCategoryFilter();
      }
    };

    return {
      load,
      renderProjects,
      applyCategoryFilter,
      setCategory: (category) => {
        activeCategory = category === 'all' ? 'all' : normalizeCategory(category);
        applyCategoryFilter();
      }
    };
  };

  const serializeProjectsHtml = (projects, options = {}) => {
    const clean = dedupeProjects(projects);
    const wrap = document.createElement('div');
    wrap.className = 'projects-grid';
    clean.forEach((p, idx) => {
      const card = createProjectCardElement(p, { ...options, eager: idx < 3 });
      wrap.append(card);
    });
    return `<!-- GALLERY PROJECTS GRID -->\n${wrap.outerHTML}`;
  };

  global.PortfolioGallery = {
    normalizeCategory,
    normalizeTags,
    sanitizeLinkUrl,
    normalizeProject,
    dedupeProjects,
    getProjectCapabilities,
    createProjectCardElement,
    openLightbox,
    mountPortfolioGallery,
    serializeProjectsHtml
  };
})(window);
