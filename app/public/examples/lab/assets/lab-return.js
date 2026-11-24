(function () {
  'use strict';

  var concepts = [
    {
      slug: 'cabinet-concept',
      title: 'Cabinet Lab',
      type: 'Interactive design study',
      suite: 'construction',
      hint: 'Try a finish, change a layout and compare your choices.'
    },
    {
      slug: 'house-explorer',
      title: 'Farm House',
      type: 'Interactive property study',
      suite: 'construction',
      hint: 'Choose a view, change the light, and explore the house, barn, and grounds.'
    },
    {
      slug: 'walkup-3d',
      title: 'Six-Story Walk-Up',
      type: 'Capability build',
      suite: 'spatial-nyc',
      hint: 'Drag to spin the block. Pinch to lean in.'
    },
    {
      slug: 'terminal-3d',
      title: 'Neon District',
      type: 'Capability build',
      suite: 'spatial-nyc',
      hint: 'Tap a beacon to fly in. Drag to orbit the block.'
    },
    {
      slug: 'pill-scroll',
      title: 'Scroll Into Motion',
      type: 'Motion study',
      suite: 'motion-playground',
      hint: 'Scroll slow — the pill blooms into a film. Drag back to rewind.'
    },
    {
      slug: 'micro-animations',
      title: 'Micro-Animations',
      type: 'Interaction arcade',
      suite: 'motion-playground',
      hint: 'Follow the coach — press, throw, hold, undo. Feel it answer.'
    },
    {
      slug: 'aha-laser',
      title: 'AHA Laser Poster',
      type: 'Responsive poster',
      suite: 'motion-playground',
      hint: 'Watch the laser draw the brand — then pull the chain.'
    },
    {
      slug: 'studio-engine',
      title: 'Studio Engine',
      type: 'Interactive business tool',
      suite: 'business-systems',
      hint: 'Tap a business — watch it build. Then change the vibe.'
    },
    {
      slug: 'growth-street',
      title: 'Growth Street',
      type: 'Systems story',
      suite: 'business-systems',
      hint: 'Scroll the five chapters — every number is drawn, not charted.'
    },
    {
      slug: 'goliath',
      title: 'Goliath',
      type: 'Brand campaign',
      suite: 'brand-campaign',
      hint: 'Scroll to paste the posters up. Scroll back to peel them off.'
    },
    {
      slug: 'pool-room',
      title: 'The Pool Room',
      type: 'Cinema build',
      suite: 'cinema',
      hint: 'Turn the sound on — every clack sits on a real collision.'
    }
  ];

  function currentConcept() {
    var match = location.pathname.match(/\/examples\/lab\/concepts\/([^/]+)/);
    if (!match) return null;
    var item = concepts.find(function (concept) {
      return concept.slug === match[1];
    });
    if (!item) return null;
    // Tour order spans every build so prev/next never dead-ends in a small suite.
    return {
      item: item,
      siblings: concepts,
      index: concepts.indexOf(item)
    };
  }

  function route(item) {
    return '/examples/lab/concepts/' + item.slug + '/';
  }

  function addAsset(tag, attributes) {
    var element = document.createElement(tag);
    Object.keys(attributes).forEach(function (key) {
      element.setAttribute(key, attributes[key]);
    });
    document.head.appendChild(element);
  }

  function makeLink(className, label, href, ariaLabel) {
    var link = document.createElement('a');
    link.className = className;
    link.href = href;
    link.textContent = label;
    if (ariaLabel) link.setAttribute('aria-label', ariaLabel);
    return link;
  }

  function makeButton(className, label) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    return button;
  }

  function init() {
    var current = currentConcept();
    if (!current || document.querySelector('.lab-concept-shell')) return;

    // Each concept links this stylesheet from its head. This is the fallback
    // for a page that does not, so the controls are never left unstyled.
    if (!document.querySelector('link[data-lab-concept-shell]')) {
      addAsset('link', {
        rel: 'stylesheet',
        href: '/examples/lab/assets/concept-shell.css',
        'data-lab-concept-shell': ''
      });
    }

    document.documentElement.classList.add('lab-concept-page');
    document.documentElement.setAttribute('data-lab-concept', current.item.slug);

    if (window.self !== window.top || new URLSearchParams(location.search).has('embed')) {
      document.documentElement.classList.add('lab-concept-embed');
      var compactExit = ['cabinet-concept', 'house-explorer'].includes(current.item.slug);
      var exit = makeButton('lab-embed-exit', compactExit ? '×' : 'Back to cards ×');
      exit.setAttribute('aria-label', 'Close this experience and return to all cards');
      exit.addEventListener('click', function () {
        if (window.self === window.top) {
          location.assign('/');
        } else {
          window.parent.postMessage({ type: 'lf:lab-exit', version: 1 }, location.origin);
        }
      });
      document.body.appendChild(exit);
      return;
    }

    var previousItem = current.siblings[
      (current.index - 1 + current.siblings.length) % current.siblings.length
    ];
    var nextItem = current.siblings[
      (current.index + 1) % current.siblings.length
    ];

    var shell = document.createElement('aside');
    shell.className = 'lab-concept-shell';
    shell.setAttribute('aria-label', 'The Lab controls');

    var back = makeLink(
      'lab-concept-shell__back',
      'THE LAB',
      '/examples/lab/#showroom',
      'Back to The Lab'
    );

    var identity = document.createElement('div');
    identity.className = 'lab-concept-shell__identity';
    var title = document.createElement('strong');
    title.textContent = current.item.title;
    var type = document.createElement('span');
    type.textContent = current.item.type + ' · ' +
      (current.index + 1) + ' of ' + current.siblings.length;
    identity.append(title, type);

    var actions = document.createElement('div');
    actions.className = 'lab-concept-shell__actions';
    var build = makeLink(
      'lab-concept-shell__build',
      'Build yours',
      '/tech-audit/?source=lab_' + encodeURIComponent(current.item.slug),
      'Talk to Little Fight NYC about building something like ' + current.item.title
    );
    var replay = makeButton('lab-concept-shell__replay', 'Replay');
    var previous = makeLink(
      'lab-concept-shell__nav',
      '‹',
      route(previousItem),
      'Previous build: ' + previousItem.title
    );
    var next = makeLink(
      'lab-concept-shell__nav',
      '›',
      route(nextItem),
      'Next build: ' + nextItem.title
    );
    actions.append(build, replay, previous, next);
    shell.append(back, identity, actions);

    var hint = document.createElement('p');
    hint.className = 'lab-concept-hint';
    hint.setAttribute('role', 'status');
    hint.setAttribute('aria-live', 'polite');
    hint.textContent = current.item.hint;

    var status = document.querySelector('.lab-build-disclosure');
    if (!status) {
      status = document.createElement('p');
      status.className = 'lab-concept-status';
      status.setAttribute('role', 'note');
      status.textContent = 'Interactive demonstration. Any people, places, numbers, or business states shown here are illustrative unless the page says otherwise. This is not a client result or a promise.';
    }

    // The notice opens in full, then rests as a small labelled control so it
    // stops covering the scene. Its wording stays readable by assistive
    // technology in both states and one press brings it back.
    var noticeText = status.textContent.replace(/\s+/g, ' ').trim();
    var noticeBody = document.createElement('span');
    noticeBody.className = 'lab-disclosure__text';
    noticeBody.id = 'lab-disclosure-text';
    noticeBody.textContent = noticeText;
    var noticeToggle = makeButton('lab-disclosure__toggle', '');
    noticeToggle.setAttribute('aria-controls', noticeBody.id);
    // Phosphor "info" (regular), MIT License, phosphoricons.com
    noticeToggle.innerHTML = '<svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false"><path d="M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm0,192a88,88,0,1,1,88-88A88.1,88.1,0,0,1,128,216Zm16-40a8,8,0,0,1-8,8,16,16,0,0,1-16-16V128a8,8,0,0,1,0-16,16,16,0,0,1,16,16v40A8,8,0,0,1,144,176ZM112,84a12,12,0,1,1,12,12A12,12,0,0,1,112,84Z"/></svg><span class="lab-disclosure__label">Illustrative demo</span>';
    status.textContent = '';
    status.append(noticeToggle, noticeBody);
    status.classList.add('is-enhanced');
    var noticeTimer = 0;

    function publishNoticeOffset() {
      // How far the open notice reaches past its resting height. A scene can
      // translate its own title by this amount instead of sitting underneath.
      var extra = status.classList.contains('is-compact')
        ? 0
        : Math.max(0, Math.ceil(status.getBoundingClientRect().height) - 46);
      document.documentElement.style.setProperty('--lab-disclosure-offset', extra + 'px');
    }

    function setNotice(open) {
      window.clearTimeout(noticeTimer);
      status.classList.toggle('is-compact', !open);
      noticeToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      noticeToggle.setAttribute('aria-label', open
        ? 'Illustrative demo. Hide this notice'
        : 'Illustrative demo. Read the full notice');
      publishNoticeOffset();
    }

    function restNoticeSoon(delay) {
      window.clearTimeout(noticeTimer);
      noticeTimer = window.setTimeout(function () {
        if (status.matches(':hover') || status.contains(document.activeElement)) {
          restNoticeSoon(2500);
        } else {
          setNotice(false);
        }
      }, delay);
    }

    noticeToggle.addEventListener('click', function () {
      setNotice(status.classList.contains('is-compact'));
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && !status.classList.contains('is-compact') && status.contains(document.activeElement)) {
        setNotice(false);
      }
    });
    setNotice(true);
    restNoticeSoon(6000);

    replay.addEventListener('click', function () {
      var replayEvent = new CustomEvent('lab:replay', { cancelable: true });
      var shouldFallback = document.dispatchEvent(replayEvent);
      var trigger = document.querySelector(
        '[data-replay], #replayBtn, .replay-btn, [aria-label*="Replay"], [aria-label*="replay"]'
      );
      if (trigger && trigger !== replay && typeof trigger.click === 'function') {
        trigger.click();
      } else if (shouldFallback) {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
      hint.textContent = 'Replay started.';
      hint.classList.add('is-visible');
      window.setTimeout(function () {
        hint.classList.remove('is-visible');
        hint.textContent = current.item.hint;
      }, 1800);
    });

    document.body.append(shell, status, hint);

    // Direct demos share the viewport with this fixed footer. Publish its real
    // occupied height so a responsive scene can keep its own controls above it.
    function measureShell() {
      document.documentElement.style.setProperty('--lab-shell-clearance',
        Math.ceil(window.innerHeight - shell.getBoundingClientRect().top + 8) + 'px');
      publishNoticeOffset();
    }
    new ResizeObserver(measureShell).observe(shell);
    new ResizeObserver(measureShell).observe(status);
    window.addEventListener('resize', measureShell, { passive: true });
    measureShell();

    window.setTimeout(function () {
      hint.classList.add('is-visible');
    }, 600);
    window.setTimeout(function () {
      hint.classList.remove('is-visible');
    }, 4200);

  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
