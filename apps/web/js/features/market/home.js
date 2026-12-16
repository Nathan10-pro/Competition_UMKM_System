import { renderNavbar } from '../../components/navbar.js';
import { redirectIfAuthenticated } from '../../lib/auth.js';

if (!redirectIfAuthenticated()) {
  renderNavbar('index');

  const tabs = document.querySelectorAll('[data-showcase-tab]');
  const panels = document.querySelectorAll('[data-showcase-panel]');
  const sideItems = document.querySelectorAll('[data-showcase-side]');

  function activateShowcase(key) {
    tabs.forEach((btn) => {
      const active = btn.dataset.showcaseTab === key;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    sideItems.forEach((item) => {
      item.classList.toggle('is-active', item.dataset.showcaseSide === key);
    });
    panels.forEach((panel) => {
      panel.classList.toggle('is-active', panel.dataset.showcasePanel === key);
    });
  }

  tabs.forEach((btn) => {
    btn.addEventListener('click', () => activateShowcase(btn.dataset.showcaseTab));
  });

  document.querySelectorAll('[data-faq-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = btn.closest('.lp-faq-item');
      const answer = item?.querySelector('.lp-faq-a');
      if (!item || !answer) return;
      const isOpen = item.classList.contains('is-open');
      item.classList.toggle('is-open', !isOpen);
      btn.setAttribute('aria-expanded', String(!isOpen));
      answer.hidden = isOpen;
    });
  });
}
