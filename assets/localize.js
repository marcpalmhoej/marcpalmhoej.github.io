// Redirects Cargo CDN media URLs to the local copies in /assets/media
(function () {
  // Serve Cargo's page API from our own static copies (/assets/pages/<purl>.json), so the site no longer depends on Cargo's servers.
  (function () {
    var API = /^https?:\/\/api\.cargo\.site\/v1\/pages\/\d+\/url\/([^?#]+)/;
    function mapApi(u) { var m = API.exec(String(u)); return m ? '/assets/pages/' + m[1] + '.json' : u; }
    var xhrOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      var args = Array.prototype.slice.call(arguments); args[1] = mapApi(url);
      return xhrOpen.apply(this, args);
    };
    var nativeFetch = window.fetch;
    if (nativeFetch) window.fetch = function (input, init) {
      try {
        if (typeof input === 'string') input = mapApi(input);
        else if (input && input.url) { var m = mapApi(input.url); if (m !== input.url) input = new Request(m, input); }
      } catch (e) {}
      return nativeFetch.call(this, input, init);
    };
  })();

  var RE = /^https?:\/\/freight\.cargo\.site\/.*?\/([A-Z]\d{15,})\/([^?#]+)/;
  var files = null;
  function local(u) {
    if (typeof u !== 'string') return u;
    var m = RE.exec(u);
    if (!m) return u;
    var name = m[2];
    try { name = decodeURIComponent(name); } catch (e) {}
    name = name.replace(/\.mov$/i, '.mp4');
    return '/assets/media/' + m[1] + '-' + encodeURIComponent(name);
  }
  function fixSrcset(v) {
    return String(v).split(',').map(function (p) {
      var t = p.trim().split(/\s+/); t[0] = local(t[0]); return t.join(' ');
    }).join(', ');
  }
  function patchProp(proto, prop, fn) {
    var d = Object.getOwnPropertyDescriptor(proto, prop);
    if (!d || !d.set) return;
    Object.defineProperty(proto, prop, {
      configurable: true, enumerable: d.enumerable, get: d.get,
      set: function (v) { d.set.call(this, fn(v)); }
    });
  }
  [[HTMLImageElement.prototype, 'src'], [HTMLMediaElement.prototype, 'src'],
   [HTMLSourceElement.prototype, 'src'], [HTMLVideoElement.prototype, 'poster']
  ].forEach(function (x) { patchProp(x[0], x[1], local); });

  // Cargo compares the src it set with img.src. Keep the original string when it resolves to the same URL.
  (function () {
    var d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    if (!d || !d.set) return;
    Object.defineProperty(HTMLImageElement.prototype, 'src', {
      configurable: true, enumerable: d.enumerable,
      get: function () {
        var real = d.get.call(this), raw = this.__rawSrc;
        if (raw != null) {
          try { if (new URL(local(raw), location.href).href === real) return raw; } catch (e) {}
        }
        return real;
      },
      set: function (v) { this.__rawSrc = v; d.set.call(this, v); }
    });
  })();
  patchProp(HTMLImageElement.prototype, 'srcset', fixSrcset);
  patchProp(HTMLSourceElement.prototype, 'srcset', fixSrcset);
  var setAttr = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (n, v) {
    var k = String(n).toLowerCase();
    if (k === 'src' || k === 'poster' || k === 'data-src') v = local(v);
    else if (k === 'srcset') v = fixSrcset(v);
    return setAttr.call(this, n, v);
  };

  // Browsers only autoplay muted, inline videos. Mute autoplaying videos that have no controls.
  function prep(v) {
    if (!(v instanceof HTMLVideoElement) || v.controls) return;
    if (!(v.autoplay || v.hasAttribute('autoplay'))) return;
    v.muted = true; v.defaultMuted = true;
    v.setAttribute('muted', ''); v.setAttribute('playsinline', '');
    v.playsInline = true;
  }
  function scan(root) {
    if (!root.querySelectorAll) return;
    if (root instanceof HTMLVideoElement) prep(root);
    root.querySelectorAll('video').forEach(prep);
  }
  var play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () { prep(this); return play.apply(this, arguments); };
  var attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function () {
    var root = attach.apply(this, arguments);
    new MutationObserver(function (list) {
      list.forEach(function (m) { m.addedNodes.forEach(scan); });
    }).observe(root, { childList: true, subtree: true });
    return root;
  };
  new MutationObserver(function (list) {
    list.forEach(function (m) { m.addedNodes.forEach(scan); });
  }).observe(document, { childList: true, subtree: true });

  // Cargo only loads media once its own visibility signal fires. Send that signal for items near the viewport.
  function kick() {
    var fire = window.__cargoFire;
    if (!fire) return;
    var vh = window.innerHeight || 800, vw = window.innerWidth || 1200;
    document.querySelectorAll('gallery-slideshow, gallery-freeform, gallery-grid, gallery-justify, gallery-columns, media-item').forEach(function (el) {
      var r = el.getBoundingClientRect();
      var near = r.bottom > -vh * 1.5 && r.top < vh * 2.5 && r.right > -vw && r.left < vw * 2;
      if (!near) return;
      var d = { hasLayout: true, visible: true, position: 'inside' };
      try { fire(el, 'lazyLoadIntersectionChange', d, { bubbles: false }); } catch (e) {}
      var inside = r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
      try { fire(el, 'viewportIntersectionChange', { hasLayout: true, visible: inside, position: inside ? 'inside' : (r.bottom <= 0 ? 'above' : 'below') }, { bubbles: false }); } catch (e) {}
    });
  }
  var pending = false;
  function schedule() { if (pending) return; pending = true; setTimeout(function () { pending = false; kick(); }, 120); }
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  var ticks = 0, timer = setInterval(function () { kick(); if (++ticks > 40) clearInterval(timer); }, 500);

  // Education / Work switch on the Info page (the original script was commented out in Cargo).
  window.show = function (section) {
    var edu = document.getElementById('education'), work = document.getElementById('work');
    if (edu) edu.style.display = section === 'education' ? 'block' : 'none';
    if (work) work.style.display = section === 'work' ? 'block' : 'none';
    document.querySelectorAll('.education-work h2 span').forEach(function (sp) {
      var isEdu = /education/i.test(sp.textContent);
      var active = isEdu ? section === 'education' : section === 'work';
      sp.style.color = active ? '' : '#999';
      sp.setAttribute('role', 'button'); sp.setAttribute('tabindex', '0');
      sp.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  };
  function initSwitch() {
    document.querySelectorAll('.education-work').forEach(function (el) {
      if (el.__switchReady) return;
      el.__switchReady = true;
      window.show('work');
      el.querySelectorAll('h2 span').forEach(function (sp) {
        sp.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); sp.click(); }
        });
      });
    });
  }
  new MutationObserver(initSwitch).observe(document, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', initSwitch);

  // Make the Education / Work block use the same type as the rest of the Info page.
  (function () {
    var st = document.createElement('style');
    st.textContent =
      '.education-work h2 span{font:inherit !important;letter-spacing:inherit !important}' +
      '.address a,.education-work h2 span{text-decoration:none !important;background-image:linear-gradient(currentColor,currentColor);background-repeat:no-repeat;background-position:0 100%;background-size:0% 1px;transition:background-size .35s ease,color .3s ease !important}' +
      '.address a:hover,.address a:focus-visible,.address a:active,.education-work h2 span:hover,.education-work h2 span:focus-visible,.education-work h2 span[aria-pressed="true"]{background-size:100% 1px}' +
      '.education-work .year{font:inherit !important;letter-spacing:inherit !important;color:rgb(255,255,255) !important;text-decoration:underline !important;text-decoration-thickness:1px !important;text-underline-offset:0.2em !important}' +
      '.education-work #education,.education-work #work{' +
      'font-size:calc(var(--font-scale) * var(--font-size) * 1.0435) !important;' +
      'line-height:1.45 !important;color:rgba(255,255,255,.85) !important}';
    (document.head || document.documentElement).appendChild(st);
  })();

  // Desktop menu: name and links 15% bigger.
  (function () {
    var st = document.createElement('style');
    st.textContent = 'body:not(.mobile) .brand{font-size:calc(1.55rem * 1.0695) !important}' +
      'body:not(.mobile) .nav-link{font-size:calc(1.35rem * 1.0695) !important}';
    (document.head || document.documentElement).appendChild(st);
  })();

  // Works list (desktop): identical space after every project (pages differ in trailing <br>s).
  (function () {
    var st = document.createElement('style');
    st.textContent = 'body:not(.mobile) .stacked-page bodycopy > br{display:none !important}' +
      'body:not(.mobile) .stacked-page bodycopy > column-set{margin-bottom:20px !important}';
    (document.head || document.documentElement).appendChild(st);
  })();

  // Info page (desktop): About Me column 10% wider, and its heading aligned with the other columns.
  (function () {
    var st = document.createElement('style');
    st.textContent = 'body:not(.mobile) .about-me .contactme h2 br{display:none !important}' +
      'body:not(.mobile) .about-me,body:not(.mobile) .clients,body:not(.mobile) .education-work{top:0 !important;margin-top:0 !important}' +
      '.education-work .entry-gap{display:block;height:1.45em}' +
      'body.mobile .nav-link{translate:0 5vh}' +
      'body.mobile .menu-button{translate:-2vw 2vh}' +
      'body.mobile .project-block .text-columns{gap:12px !important}' +
      'body.mobile .project-block .column-1{flex:0 0 38% !important;min-width:0}' +
      'body.mobile .project-block .column-2{flex:1 1 0 !important;min-width:0}' +
      'body.mobile .project-block .video-info{white-space:nowrap;-webkit-text-size-adjust:100%;text-size-adjust:100%}' +
      'body.mobile .project-block .column-text{-webkit-text-size-adjust:100%;text-size-adjust:100%}' +
      'body.mobile .project-block .video-info strong{font-size:inherit !important}' +
      'body.mobile column-set:has(.about-me){display:grid !important;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);grid-template-rows:auto auto auto;column-gap:12px !important;row-gap:0 !important;align-items:start}' +
      'body.mobile column-set:has(.about-me) > column-unit{min-width:0;width:auto !important;max-width:none !important}' +
      'body.mobile column-set:has(.about-me) > column-unit[slot="0"]{grid-column:1 / -1}' +
      'body.mobile column-set:has(.about-me) > column-unit:has(.clients){display:contents !important}' +
      'body.mobile column-set:has(.about-me) > column-unit:has(.education-work){grid-column:1;grid-row:2;margin-top:26px !important}' +
      'body.mobile column-set:has(.about-me) .clients{grid-column:2;grid-row:2;align-self:start;margin-bottom:0 !important;top:0 !important}' +
      'body.mobile column-set:has(.about-me) column-unit:has(.clients) > h2{grid-column:2;grid-row:2;align-self:start;margin-top:26px !important}' +
      'body.mobile column-set:has(.about-me) column-unit:has(.clients) > br{display:none}' +
      'body.mobile column-set:has(.about-me) .contact-moved{grid-column:2;grid-row:3;align-self:end;justify-self:start;text-align:left;margin:0 !important}' +
      'body.mobile column-set:has(.about-me) .contact-moved .contactme-mobile,body.mobile column-set:has(.about-me) .contact-moved > br{display:none !important}' +
      'body.mobile column-set:has(.about-me) .contact-moved .address,body.mobile column-set:has(.about-me) .contact-moved .address-wrapper{text-align:left;margin:0 !important;padding:0 !important}' +
      'body.mobile #mp-portrait{grid-column:1;grid-row:3;width:100%;height:auto;display:block;margin-top:26px}' +
      'body:not(.mobile) column-set:has(.about-me){position:relative}' +
      'body:not(.mobile) #mp-portrait{position:absolute;display:block;height:auto;max-width:none}' +
      'body:not(.mobile) .about-me .contactme-mobile,body:not(.mobile) .about-me .address br{display:none !important}' +
      'body:not(.mobile) .about-me .address-wrapper{position:absolute;white-space:nowrap;margin:0 !important;padding:0 !important;width:max-content}' +
      '#mp-footer-mobile{overflow:hidden}#mp-footer-mobile>div{will-change:transform}' +
      'body.mobile .nav-link.active{font-weight:600 !important;color:#fff !important;text-decoration:underline !important;text-underline-offset:4px}' +
      'body:not(.mobile) .about-me .contactme-mobile{margin-top:-46px !important}' +
      'body.mobile .education-work .entry-gap{height:1.23em}' +
      '.about-text,.about-text p,#work,#education,.clients{padding-top:0 !important;margin-top:0 !important;vertical-align:top !important}' +
      '.about-text p,.address p,.address a,' +
      '.clients,#education,#work{' +
      'font-family:"Helvetica Neue",Helvetica,sans-serif !important;' +
      'font-size:calc(var(--font-scale) * var(--font-size) * 1.0435) !important;' +
      'line-height:1.45 !important;font-weight:400 !important;color:rgba(255,255,255,.85) !important;letter-spacing:normal !important}' +
      '.address p,.about-text p{margin-top:0 !important;margin-bottom:0 !important}' +
      'body.mobile .address p br{display:none !important}' +
      'body.mobile column-set:has(.about-me){gap:22px !important}' +
      'body.mobile column-set:has(.about-me) > column-unit{margin:0 !important;padding:0 !important}' +
      'body.mobile column-unit[slot="0"] > br,body.mobile .contactme-mobile h2 br,body.mobile .about-me > br:first-child{display:none !important}' +
      'body.mobile .about-text p br:last-child,body.mobile .clients br:nth-last-child(-n+2){display:none !important}' +
      'body.mobile .contact-moved{margin-top:22px !important}' +
      'body.mobile .about-me{top:0 !important}' +
      'body.mobile .contactme-mobile{margin-top:0 !important}' +
      'body.mobile .about-text .contactme h2 br{display:none !important}' +
      'body:not(.mobile) column-set:has(.about-me){flex-wrap:nowrap !important}';
    (document.head || document.documentElement).appendChild(st);
    var FACTOR = 1.15;
    function widen(first, force) {
      // Measure the column at Cargo's own width, then add exactly +10% via min-width.
      if (!force && first.style.getPropertyValue('min-width')) return;   // already applied
      first.style.removeProperty('min-width');
      var base = first.getBoundingClientRect().width;
      if (!base) return;
      first.style.setProperty('min-width', (base * FACTOR).toFixed(2) + 'px', 'important');
    }
    function sideBySide(set) {
      var u = set.querySelectorAll(':scope > column-unit');
      if (u.length < 2) return false;
      var t0 = u[0].getBoundingClientRect().top;
      for (var i = 1; i < u.length; i++) if (Math.abs(u[i].getBoundingClientRect().top - t0) > 2) return false;
      return true;
    }
    function run(force) {
      var phone = document.body && document.body.classList.contains('mobile');
      document.querySelectorAll('column-set').forEach(function (set) {
        var first = set.querySelector(':scope > column-unit[slot="0"]');
        if (!first || !first.querySelector('.about-me')) return;
        if (phone) {   // phone: Contact Me goes last
          var cm = first.querySelector('.contactme-mobile'), last = set.querySelector(':scope > column-unit:last-of-type');
          var wrap = cm && cm.parentElement;
          if (wrap && last && last !== first && wrap.parentElement !== last) {
            wrap.__home = first; wrap.classList.add('contact-moved'); last.appendChild(wrap);
          }
          set.style.removeProperty('flex-wrap');
          if (first.style.getPropertyValue('min-width')) first.style.removeProperty('min-width');
          first.__key = null; return;
        }
        var moved = set.querySelector('.contact-moved');
        if (moved && moved.__home) { moved.classList.remove('contact-moved'); moved.__home.appendChild(moved); }
        // Keep the three columns in one row in every browser (no :has() needed).
        if (set.style.getPropertyValue('flex-wrap') !== 'nowrap') set.style.setProperty('flex-wrap', 'nowrap', 'important');
        if (force) first.__noWiden = false;
        if (first.__noWiden || !sideBySide(set)) {
          if (first.style.getPropertyValue('min-width')) first.style.removeProperty('min-width');
          return;
        }
        if (!first.__seenAt) first.__seenAt = Date.now();
        var key = Math.round(set.getBoundingClientRect().width) + '/' + window.innerWidth;
        if (force || first.__key !== key) { first.__key = key; widen(first, true); } else { widen(first, false); }
        // Safety: if the wider column pushes anything out of the row, undo it for good.
        var units = set.querySelectorAll(':scope > column-unit');
        var lastRight = units.length ? units[units.length - 1].getBoundingClientRect().right : 0;
        if (first.style.getPropertyValue('min-width') && (!sideBySide(set) || lastRight > window.innerWidth - 8)) {
          first.style.removeProperty('min-width');
          first.__noWiden = true;
        }
      });
    }
    var resizeTimer;
    window.addEventListener('resize', function () { clearTimeout(resizeTimer); resizeTimer = setTimeout(function () { run(true); }, 500); });
    setInterval(function () { run(false); }, 400);   // re-applies if Cargo re-renders the column
    document.addEventListener('DOMContentLoaded', function () { run(false); });
  })();

  // Info page (desktop): level the menu and the first text lines of all three columns with the headings.
  (function () {
    function firstTop(el) {
      if (!el) return null;
      var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: function (n) { return n.textContent.trim() ? 1 : 2; } });
      var n = w.nextNode(); if (!n) return null;
      var r = document.createRange(); r.selectNodeContents(n);
      var rects = r.getClientRects(); return rects.length ? rects[0].top : null;
    }
    function shift(el, delta) {
      var off = (el.__alignOff || 0) + delta;
      el.__alignOff = off;
      el.style.transform = Math.abs(off) < 0.05 ? '' : 'translateY(' + off.toFixed(2) + 'px)';
    }
    function visible(el) { return el && getComputedStyle(el).display !== 'none' ? el : null; }
    function resetAlign() {
      [document.querySelector('.brand'), document.getElementById('education'), document.getElementById('work'), document.querySelector('.clients')].forEach(function (el) {
        if (el && (el.__alignOff || el.style.transform)) { el.__alignOff = 0; el.style.transform = ''; }
      });
    }
    function alignInfo() {
      var brand = document.querySelector('.brand');
      var about = document.querySelector('.about-text p');
      var ew = document.querySelector('.education-work');
      var clients = document.querySelector('.clients');
      if (!(about && ew && clients)) { resetAlign(); return; }
      var set = ew.closest('column-set');
      var phone = document.body && document.body.classList.contains('mobile');
      if (phone || !set || !(function () {
        var u = set.querySelectorAll(':scope > column-unit'); if (u.length < 2) return false;
        var t0 = u[0].getBoundingClientRect().top;
        for (var i = 1; i < u.length; i++) if (Math.abs(u[i].getBoundingClientRect().top - t0) > 2) return false;
        return true;
      })()) { resetAlign(); return; }
      // 1. menu level with the column headings
      var head = firstTop(ew.querySelector('h2')), b = firstTop(brand);
      if (head != null && b != null && Math.abs(head - b) > 0.04) shift(brand, head - b);
      // 2. first line of text level across the three columns (About text is the reference)
      var ref = firstTop(about);
      var edu = document.getElementById('education'), work = document.getElementById('work');
      var shown = visible(edu) || visible(work);
      var cur = firstTop(shown);
      if (ref != null && cur != null && Math.abs(ref - cur) > 0.04) {
        var d = ref - cur; [edu, work].forEach(function (e) { if (e) shift(e, d); });
      }
      var c = firstTop(clients);
      if (ref != null && c != null && Math.abs(ref - c) > 0.04) shift(clients, ref - c);
    }
    setInterval(alignInfo, 400);
    window.addEventListener('resize', function () { setTimeout(alignInfo, 600); });
    var origShow = window.show;
    window.show = function (sec) { origShow.apply(this, arguments); alignInfo(); };
  })();

  // Footer: 5% bigger everywhere, and shown on the Info page (desktop) like on Works.
  (function () {
    var css = document.createElement('style');
    css.textContent =
      '#mp-footer .mp-footer-left,#mp-footer .mp-footer-right{font-size:1.05rem !important}' +
      '#mp-footer{margin-top:1rem;padding-left:17.5px}' +
      '#mp-footer .mp-footer-inner{border-top:1px solid #444;padding-top:.5rem;display:flex;justify-content:space-between;align-items:center;width:100%}' +
      '#mp-footer .mp-footer-left{text-align:left;padding-left:0}#mp-footer .mp-footer-right{text-align:right}';
    (document.head || document.documentElement).appendChild(css);
    function ensureFooter() {
      var ew = document.querySelector('.education-work');
      var injected = document.querySelector('bodycopy[data-info-footer]');
      var phone = document.body && document.body.classList.contains('mobile');
      if (!ew || phone) { if (injected) { injected.remove(); } return; }   // footer is desktop-only, like on Works
      var pc = ew.closest('.page-content');
      if (!pc) return;
      // Fill the window exactly (minus the wrapper's own bottom padding) so the page doesn't scroll.
      var pb = parseFloat(getComputedStyle(pc.parentElement).paddingBottom) || 0;
      var minH = 'calc(100vh - ' + pb.toFixed(2) + 'px)';
      if (pc.style.minHeight !== minH) pc.style.minHeight = minH;
      if (pc.querySelector('#mp-footer')) return;
      var bc = document.createElement('bodycopy');
      bc.setAttribute('data-info-footer', '');
      bc.setAttribute('style', '--fit-height:10px;--resize-parent-width:100%;margin-top:auto');
      bc.innerHTML = '<div id="mp-footer"><div class="mp-footer-inner"><div class="mp-footer-left">All Rights Reserved.</div>' +
                     '<div class="mp-footer-right">Marc Palmhøj © 2026</div></div></div>';
      pc.style.boxSizing = 'border-box'; pc.style.display = 'flex'; pc.style.flexDirection = 'column';
      pc.appendChild(bc);
    }
    setInterval(ensureFooter, 400);
  })();

  // Footer on phones: one at the very bottom of every page, clear of the menu button.
  (function () {
    var css = document.createElement('style');
    css.textContent = '#mp-footer-mobile{display:grid;grid-template-columns:1fr 1fr;align-items:center;box-sizing:border-box;width:auto;clear:both;' +
      'margin:40px 8px 0;padding:10px 0 calc(14px + env(safe-area-inset-bottom));border-top:1px solid #444;color:rgba(255,255,255,.85);font-family:"Helvetica Neue",Helvetica,sans-serif,"Helvetica Neue Regular";font-weight:400;font-size:.95rem;line-height:1.5}' +
      '#mp-footer-mobile>div:first-child{text-align:left}#mp-footer-mobile>div:last-child{text-align:right}';
    (document.head || document.documentElement).appendChild(css);
    function ensureMobileFooter() {
      var f = document.getElementById('mp-footer-mobile');
      var phone = document.body && document.body.classList.contains('mobile');
      var pages = [].filter.call(document.querySelectorAll('.page'), function (pg) {
        return !pg.classList.contains('pinned') && !pg.classList.contains('fixed') && pg.offsetHeight > 0;
      });
      var last = pages[pages.length - 1];
      var has = [].some.call(document.querySelectorAll('#mp-footer'), function (e) { return e.offsetHeight > 0; });
      if (!phone || !last || has) { if (f) f.remove(); return; }
      if (f && f.previousElementSibling === last) return;
      if (!f) {
        f = document.createElement('div');
        f.id = 'mp-footer-mobile';
        f.innerHTML = '<div>Marc Palmh\u00f8j \u00a9 2026</div><div>All Rights Reserved.</div>';
      }
      last.parentNode.insertBefore(f, last.nextSibling);
    }
    setInterval(ensureMobileFooter, 400);
    // Lift the menu button above the footer when the footer is on screen, so they never overlap.
    function liftMenuButton() {
      var f = document.getElementById('mp-footer-mobile'), b = document.querySelector('.menu-button');
      if (!b) return;
      var lift = 0;
      if (f) {
        var bottom = b.getBoundingClientRect().bottom + (parseFloat(b.getAttribute('data-lift')) || 0);
        lift = Math.max(0, Math.round(bottom - f.getBoundingClientRect().top + 6));
      }
      if (b.getAttribute('data-lift') === String(lift)) return;
      b.setAttribute('data-lift', lift);
      b.style.translate = lift ? '-2vw calc(2vh - ' + lift + 'px)' : '';
    }
    window.addEventListener('scroll', liftMenuButton, true);
    // Portrait on the info page: beside Contact Me (mobile: in the grid; desktop: under the menu column).
    function ensurePortrait() {
      var set = [].filter.call(document.querySelectorAll('column-set'), function (c) { return c.querySelector('.about-me'); })[0];
      if (!set) return;
      var img = set.querySelector('#mp-portrait');
      var home = set.querySelector('.clients') && set.querySelector('.clients').closest('column-unit');
      if (!home) return;
      if (!img) {
        img = document.createElement('img');
        img.id = 'mp-portrait';
        img.alt = 'Portrait of Marc Palmh\u00f8j';
        img.src = '/assets/media/portrait-2.jpg';
        home.appendChild(img);
      }
      if (document.body.classList.contains('mobile')) {
        img.style.left = img.style.top = img.style.width = '';
        var aw = set.querySelector('.address-wrapper');
        if (aw) aw.style.left = aw.style.top = '';
        // "Selected Clients" heading matches the "Work / Education" heading beside it.
        var we = set.querySelector('.education-work h2'), sc = home.querySelector(':scope > h2');
        if (we && sc && sc.style.fontSize !== getComputedStyle(we).fontSize) {
          sc.style.fontSize = getComputedStyle(we).fontSize;
          sc.style.lineHeight = getComputedStyle(we).lineHeight;
        }
        // Start the client list level with the first job line, whatever the phone's font metrics are.
        var year = [].filter.call(set.querySelectorAll('.education-work .year'), function (y) { return y.offsetHeight; })[0];
        var list = home.querySelector('.clients');
        if (year && list) {
          var cur = parseFloat(getComputedStyle(list).marginTop) || 0;
          var diff = year.getBoundingClientRect().top - list.getBoundingClientRect().top;
          if (Math.abs(diff) > 0.5) list.style.setProperty('margin-top', Math.max(0, cur + diff) + 'px', 'important');
        }
        var mail = set.querySelector('.contact-moved a[href^="mailto:"]');
        if (mail && mail.textContent.trim() === 'Mail') mail.textContent = 'Mail (Request Portfolio)';
        // Mail and Phone: identical size, matching the client list (iOS can otherwise inflate one line).
        if (list) {
          var size = parseFloat(getComputedStyle(list).fontSize);
          if (mail) {
            var cell = mail.closest('.contact-moved'), rg = document.createRange();
            mail.style.whiteSpace = 'nowrap';
            rg.selectNodeContents(mail);
            var wide = rg.getBoundingClientRect().width, now = parseFloat(getComputedStyle(mail).fontSize);
            var room = set.getBoundingClientRect().right - cell.getBoundingClientRect().left - 2;
            if (wide && room > 0) size = Math.min(size, Math.floor(now * room / wide * 10) / 10);
          }
          size = size + 'px';
          [].forEach.call(set.querySelectorAll('.contact-moved .address p, .contact-moved .address a'), function (el) {
            if (el.style.fontSize !== size) el.style.setProperty('font-size', size, 'important');
            el.style.setProperty('-webkit-text-size-adjust', '100%');
          });
        }
        return;
      }
      var list2 = home.querySelector('.clients');
      if (list2) list2.style.removeProperty('margin-top');
      var mail2 = set.querySelector('a[href^="mailto:"]');
      if (mail2 && mail2.textContent.trim() === 'Mail') mail2.textContent = 'Mail (Request Portfolio)';
      // Desktop: portrait under the About text, Mail and Phone beside its bottom edge.
      var text = [].filter.call(set.querySelectorAll('.about-text p'), function (e) { return e.offsetHeight && e.textContent.trim(); });
      var contact = set.querySelector('.about-me .address-wrapper');
      if (!text.length || !contact) return;
      var range = document.createRange(), bottom = 0, left = text[0].getBoundingClientRect().left;
      text.forEach(function (p) {
        range.selectNodeContents(p);
        [].forEach.call(range.getClientRects(), function (r) { if (r.width > 5) bottom = Math.max(bottom, r.bottom); });
      });
      var foot = document.getElementById('mp-footer');
      var limit = foot && foot.offsetHeight ? Math.min(foot.getBoundingClientRect().top, innerHeight - 60) : innerHeight - 90;
      var below = contact.offsetHeight + 14;
      var top = bottom + 30, ratio = img.naturalWidth ? img.naturalWidth / img.naturalHeight : 0.725;
      var w = Math.round(Math.max(120, Math.min(innerWidth * 0.19, (limit - top - below - 18) * ratio)));
      var box = (img.offsetParent || set).getBoundingClientRect();
      img.style.left = (left - box.left) + 'px';
      img.style.top = (top - box.top) + 'px';
      img.style.width = w + 'px';
      var cbox = (contact.offsetParent || set).getBoundingClientRect();
      contact.style.left = (left - cbox.left) + 'px';
      contact.style.top = (top + w / ratio + 12 - cbox.top) + 'px';
    }
    setInterval(ensurePortrait, 300);
    // Phone project pages: description 5% larger; Year / Client / Sound each stay on one line.
    function fitProjectText() {
      if (!document.body || !document.body.classList.contains('mobile')) return;
      [].forEach.call(document.querySelectorAll('.project-block'), function (block) {
        if (!block.offsetWidth) return;
        var key = innerWidth + '/' + block.offsetWidth;
        var text = block.querySelector('.column-text'), info = block.querySelector('.video-info');
        var spills = info && info.scrollWidth > info.clientWidth + 1;
        if (block.__fit === key && !spills && (!text || text.style.fontSize)) return;
        block.__fit = key;
        if (text) {
          text.style.fontSize = '';
          text.style.setProperty('font-size', (parseFloat(getComputedStyle(text).fontSize) * 1.05) + 'px', 'important');
        }
        if (info) {
          info.style.fontSize = '';
          var range = document.createRange();
          range.selectNodeContents(info);
          var left = info.getBoundingClientRect().left, need = 0;
          [].forEach.call(range.getClientRects(), function (r) { need = Math.max(need, r.right - left); });
          var room = info.clientWidth;
          if (room && need > room) info.style.setProperty('font-size', (parseFloat(getComputedStyle(info).fontSize) * room / need * 0.98) + 'px', 'important');
        }
      });
    }
    setInterval(fitProjectText, 300);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () {
      [].forEach.call(document.querySelectorAll('.project-block'), function (b) { b.__fit = null; });
    });
    window.addEventListener('resize', ensurePortrait);
    // Footer parallax: its text moves slower than the page while it scrolls into view.
    function footerParallax() {
      var f = document.getElementById('mp-footer-mobile');
      if (!f) return;
      var r = f.getBoundingClientRect();
      var hidden = Math.max(0, Math.min(r.height, r.bottom - innerHeight));
      [].forEach.call(f.children, function (c) { c.style.transform = 'translateY(' + (-hidden * 0.6) + 'px)'; });
    }
    window.addEventListener('scroll', footerParallax, { capture: true, passive: true });
    setInterval(footerParallax, 300);
    setInterval(liftMenuButton, 200);
  })();
  // Menu: keep the current section bold and underlined (Info on the info page, Works everywhere else).
  (function () {
    setInterval(function () {
      var onInfo = /^\/(info|about-me)/.test(location.pathname);
      var want = onInfo ? '/info' : '/';
      [].forEach.call(document.querySelectorAll('.nav-link'), function (a) {
        var on = a.getAttribute('href') === want;
        if (a.classList.contains('active') !== on) a.classList.toggle('active', on);
      });
    }, 200);
  })();

  window.__localizeMedia = local;
})();
