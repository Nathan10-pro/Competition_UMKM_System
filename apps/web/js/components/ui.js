/**
 * Lightweight modal & toast helpers with keyboard focus management
 */

let lastTriggerEl = null;

export function showToast(message, type = 'default', duration = 3000) {
  let container = document.querySelector('.toast-container');
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container';
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(8px)';
    toast.style.transition = 'all 0.2s ease';
    setTimeout(() => toast.remove(), 200);
  }, duration);
}

export function openModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  if (document.activeElement instanceof HTMLElement) {
    lastTriggerEl = document.activeElement;
  }
  el.classList.add('is-open');
  const dialog = el.querySelector('.modal');
  const focusTarget =
    dialog?.querySelector('input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled)') ||
    dialog;
  if (focusTarget instanceof HTMLElement) {
    if (!focusTarget.hasAttribute('tabindex') && focusTarget === dialog) {
      focusTarget.setAttribute('tabindex', '-1');
    }
    requestAnimationFrame(() => focusTarget.focus());
  }
}

export function closeModal(id) {
  const el = id ? document.getElementById(id) : document.querySelector('.modal-backdrop.is-open');
  if (!el) return;
  el.classList.remove('is-open');
  if (lastTriggerEl && document.contains(lastTriggerEl)) {
    lastTriggerEl.focus();
    lastTriggerEl = null;
  }
}

export function setupModalClose() {
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        closeModal(backdrop.id);
      }
    });
  });
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.closeModal || btn.closest('.modal-backdrop')?.id;
      closeModal(id);
    });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop.is-open').forEach((el) => {
        closeModal(el.id);
      });
    }
  });
}
