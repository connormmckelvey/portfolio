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
    const isFlippable = hasDetails;
    return {
      hasFrontMeta,
      hasDetails,
      hasLink,
      hasAnyInfo,
      isFlippable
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
      previewFlipped = false,
      onSurfaceClick = null,
      onExpandClick = null
    } = options;

    const p = normalizeProject(rawProject);
    const caps = getProjectCapabilities(p);

    const card = document.createElement('article');
    card.className = 'project-card';
    if (isPreview) card.classList.add('admin-preview-card');
    if (caps.isFlippable) card.classList.add('is-flippable');
    if (isPreview && previewHover) card.classList.add('is-hovered');
    if (caps.isFlippable && previewFlipped) card.classList.add('is-flipped');

    card.dataset.category = p.category;
    if (p.id) card.dataset.projectId = p.id;
    card.dataset.cardMode = caps.isFlippable ? 'flip' : 'lightbox';

    const inner = document.createElement('div');
    inner.className = 'project-card-inner';

    // FRONT FACE
    const front = document.createElement('div');
    front.className = 'project-card-front';
    front.append(createMediaElement(p, { resolveAssetPath, eager, removeOnError }));

    // Full-card trigger button (kept separate from <a> link so interactive elements never nest)
    const surfaceBtn = document.createElement('button');
    surfaceBtn.type = 'button';
    surfaceBtn.className = 'project-card-surface';
    const labelTarget = p.title || 'photo';
    surfaceBtn.setAttribute(
      'aria-label',
      caps.isFlippable ? `View details for ${labelTarget}` : `Open ${labelTarget} in lightbox`
    );
    if (caps.isFlippable) {
      surfaceBtn.setAttribute('aria-expanded', previewFlipped ? 'true' : 'false');
    }
    if (typeof onSurfaceClick === 'function') {
      surfaceBtn.addEventListener('click', (e) => onSurfaceClick(e, p, card, caps));
    }
    front.append(surfaceBtn);

    // Subtle affordance badge
    const hint = document.createElement('span');
    hint.className = 'project-front-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.textContent = caps.isFlippable ? 'details ↻' : 'expand ⤢';
    front.append(hint);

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
      front.append(frontLink);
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

      front.append(overlay);
    }

    inner.append(front);

    // BACK FACE (only built when entry has real details, never placeholder filler)
    if (caps.isFlippable) {
      const back = document.createElement('div');
      back.className = 'project-card-back';

      const backHeader = document.createElement('div');
      backHeader.className = 'project-back-header';

      const kickerDate = p.kicker && p.date ? `${p.kicker} · ${p.date}` : (p.kicker || p.date);
      if (kickerDate) {
        const backKicker = document.createElement('span');
        backKicker.className = 'project-back-kicker';
        backKicker.textContent = kickerDate;
        backHeader.append(backKicker);
      }

      const controls = document.createElement('div');
      controls.className = 'project-back-controls';

      const expandBtn = document.createElement('button');
      expandBtn.type = 'button';
      expandBtn.className = 'project-back-btn';
      expandBtn.textContent = 'photo ⤢';
      expandBtn.title = 'View full photo';
      if (typeof onExpandClick === 'function') {
        expandBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          onExpandClick(p, card);
        });
      }
      controls.append(expandBtn);

      const closeBackBtn = document.createElement('button');
      closeBackBtn.type = 'button';
      closeBackBtn.className = 'project-back-btn';
      closeBackBtn.textContent = 'flip ↻';
      closeBackBtn.title = 'Flip back to photo';
      closeBackBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof onSurfaceClick === 'function') {
          onSurfaceClick(e, p, card, caps);
        }
      });
      controls.append(closeBackBtn);

      backHeader.append(controls);

      const backBody = document.createElement('div');
      backBody.className = 'project-back-body';

      if (p.title) {
        const backTitle = document.createElement('h3');
        backTitle.className = 'project-back-title';
        backTitle.textContent = p.title;
        backBody.append(backTitle);
      }

      if (p.description) {
        const backDesc = document.createElement('p');
        backDesc.className = 'project-back-desc';
        backDesc.textContent = p.description;
        backBody.append(backDesc);
      }

      if (caps.hasLink) {
        const backLink = document.createElement('a');
        backLink.href = p.link;
        backLink.target = '_blank';
        backLink.rel = 'noopener noreferrer';
        backLink.className = 'project-back-link';
        backLink.textContent = `${p.linkLabel || 'view project'} ↗`;
        backLink.addEventListener('click', (e) => e.stopPropagation());
        backBody.append(backLink);
      }

      if (p.tags.length) {
        const backTags = document.createElement('p');
        backTags.className = 'project-back-tags';
        backTags.textContent = p.tags.join(', ');
        backBody.append(backTags);
      }

      back.append(backHeader, backBody);
      inner.append(back);
    }

    card.append(inner);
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
          <span class="gallery-lightbox-counter" data-lb-counter></span>
          <div class="gallery-lightbox-nav">
            <button type="button" class="gallery-lightbox-btn" data-lb-prev aria-label="Previous item">← prev</button>
            <button type="button" class="gallery-lightbox-btn" data-lb-next aria-label="Next item">next →</button>
            <button type="button" class="gallery-lightbox-btn" data-lb-close aria-label="Close viewer">close ×</button>
          </div>
        </div>
        <div class="gallery-lightbox-stage" data-lb-stage></div>
        <div class="gallery-lightbox-info" data-lb-info hidden>
          <div class="gallery-lightbox-info-head">
            <h3 class="gallery-lightbox-title" data-lb-title></h3>
            <span class="gallery-lightbox-kicker" data-lb-kicker></span>
          </div>
          <p class="gallery-lightbox-desc" data-lb-desc></p>
          <div class="gallery-lightbox-foot">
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
      title: root.querySelector('[data-lb-title]'),
      kicker: root.querySelector('[data-lb-kicker]'),
      desc: root.querySelector('[data-lb-desc]'),
      tags: root.querySelector('[data-lb-tags]'),
      link: root.querySelector('[data-lb-link]'),
      counter: root.querySelector('[data-lb-counter]'),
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

      state.counter.textContent = state.items.length > 1 ? `${state.index + 1} / ${state.items.length}` : 'Gallery View';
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
        state.title.textContent = item.title || '';
        state.title.hidden = !item.title;
        const kickerDate = [item.kicker, item.date].filter(Boolean).join(' · ');
        state.kicker.textContent = kickerDate;
        state.kicker.hidden = !kickerDate;
        state.desc.textContent = item.description || '';
        state.desc.hidden = !item.description;
        state.tags.textContent = item.tags.length ? item.tags.join(' · ') : '';
        state.tags.hidden = !item.tags.length;
        if (item.link) {
          state.link.href = item.link;
          state.link.textContent = `${item.linkLabel || 'view project'} ↗`;
          state.link.hidden = false;
        } else {
          state.link.removeAttribute('href');
          state.link.hidden = true;
        }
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

    const setCardFlipped = (card, flipped) => {
      card.classList.toggle('is-flipped', flipped);
      const surface = card.querySelector('.project-card-surface');
      if (surface) surface.setAttribute('aria-expanded', flipped ? 'true' : 'false');
    };

    const unflipAll = (exceptCard = null) => {
      grid.querySelectorAll('.project-card.is-flipped').forEach((card) => {
        if (card !== exceptCard) setCardFlipped(card, false);
      });
    };

    const getVisibleProjects = () => {
      if (activeCategory === 'all') return currentProjects;
      return currentProjects.filter((p) => p.category === activeCategory);
    };

    const updateFilterCounts = () => {
      const counts = {
        all: currentProjects.length,
        technical: currentProjects.filter((p) => p.category === 'technical').length,
        social: currentProjects.filter((p) => p.category === 'social').length
      };
      container.querySelectorAll('[data-category-toggle]').forEach((btn) => {
        const cat = String(btn.dataset.categoryToggle || 'technical').trim().toLowerCase();
        const normalized = cat === 'all' ? 'all' : normalizeCategory(cat);
        let badge = btn.querySelector('.btn-gallery-count');
        if (!badge && currentProjects.length) {
          badge = document.createElement('span');
          badge.className = 'btn-gallery-count';
          btn.append(badge);
        }
        if (badge) {
          badge.textContent = `(${counts[normalized] ?? 0})`;
        }
      });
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
        if (visible) {
          visibleCount += 1;
        } else {
          setCardFlipped(card, false);
        }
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
          onSurfaceClick: (_e, clickedProject, clickedCard, caps) => {
            if (!caps.isFlippable) {
              const visibleItems = getVisibleProjects();
              const lbIdx = visibleItems.findIndex((item) => item.id === clickedProject.id);
              openLightbox(visibleItems, lbIdx >= 0 ? lbIdx : 0, resolveAssetPath);
              return;
            }
            const nextFlipped = !clickedCard.classList.contains('is-flipped');
            setCardFlipped(clickedCard, nextFlipped);
            if (nextFlipped) unflipAll(clickedCard);
          },
          onExpandClick: (clickedProject) => {
            const visibleItems = getVisibleProjects();
            const lbIdx = visibleItems.findIndex((item) => item.id === clickedProject.id);
            openLightbox(visibleItems, lbIdx >= 0 ? lbIdx : 0, resolveAssetPath);
          }
        });
        card.dataset.managed = 'true';
        fragment.append(card);
      });

      grid.replaceChildren(fragment);
      updateFilterCounts();
      applyCategoryFilter();
    };

    // Wire category toggles & fallback static card clicks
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

        // Static fallback card handler (before projects.json loads or in offline file:// mode)
        const card = e.target.closest('.project-card');
        if (!card || card.dataset.managed === 'true') return;
        if (e.target.closest('.project-card-surface') || e.target.closest('[data-flip-back]')) {
          if (card.classList.contains('is-flippable')) {
            const nextFlipped = !card.classList.contains('is-flipped');
            setCardFlipped(card, nextFlipped);
            if (nextFlipped) unflipAll(card);
          }
        }
      });

      document.addEventListener('click', (e) => {
        if (!e.target.closest('.project-card')) {
          unflipAll();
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
