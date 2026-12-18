import { ordersApi, paymentsApi } from '../lib/api.js';
import { formatCurrency } from '../lib/auth.js';
import { showToast } from './ui.js';
import { escapeHtml } from '../lib/stock-ui.js';

const MODAL_ID = 'qris-dynamic-modal';
const POLL_INTERVAL_MS = 3000;

const STATUS_META = {
  PENDING: { label: 'PENDING · Menunggu Pembayaran', badge: 'badge--warning' },
  VERIFYING: { label: 'VERIFYING · Memeriksa Gateway', badge: 'badge--info' },
  PAID: { label: 'PAID · Pembayaran Berhasil', badge: 'badge--success' },
  EXPIRED: { label: 'EXPIRED · QRIS Kedaluwarsa', badge: 'badge--danger' },
  FAILED: { label: 'FAILED · Pembayaran Gagal', badge: 'badge--danger' },
  CANCELLED: { label: 'CANCELLED · Dibatalkan', badge: 'badge--neutral' },
};

let activeState = {
  order: null,
  serverOffsetMs: 0,
  countdownTimer: null,
  pollTimer: null,
  busy: false,
  paidNotified: false,
  onPaid: null,
  onChange: null,
};

function hashSeed(str, index) {
  let h = 2166136261 ^ index;
  const input = String(str || 'KARYALOKA');
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function isFinderCell(r, c, top, left) {
  const dr = r - top;
  const dc = c - left;
  if (dr < 0 || dr > 6 || dc < 0 || dc > 6) return null;
  if (dr === 0 || dr === 6 || dc === 0 || dc === 6) return true;
  if (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4) return true;
  return false;
}

function isSeparator(r, c, size) {
  if (r === 7 && c <= 7) return true;
  if (c === 7 && r <= 7) return true;
  if (r === 7 && c >= size - 8) return true;
  if (c === size - 8 && r <= 7) return true;
  if (r === size - 8 && c <= 7) return true;
  if (c === 7 && r >= size - 8) return true;
  return false;
}

function isAlignmentCell(r, c) {
  const dr = Math.abs(r - 20);
  const dc = Math.abs(c - 20);
  if (dr > 2 || dc > 2) return null;
  if (dr === 2 || dc === 2) return true;
  if (dr === 0 && dc === 0) return true;
  return false;
}

export function renderDeterministicQrSvg(qrString) {
  const size = 29;
  const rects = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      let dark = null;
      const f1 = isFinderCell(r, c, 0, 0);
      const f2 = isFinderCell(r, c, 0, size - 7);
      const f3 = isFinderCell(r, c, size - 7, 0);
      const align = isAlignmentCell(r, c);

      if (f1 !== null) dark = f1;
      else if (f2 !== null) dark = f2;
      else if (f3 !== null) dark = f3;
      else if (isSeparator(r, c, size)) dark = false;
      else if (align !== null) dark = align;
      else if (r === 6 || c === 6) dark = (r + c) % 2 === 0;
      else {
        const bit = hashSeed(qrString, r * size + c);
        dark = (bit & 1) === 1;
      }

      if (dark) {
        rects.push(`<rect x="${c + 2}" y="${r + 2}" width="1" height="1" fill="#28251f"/>`);
      }
    }
  }

  return `
    <svg viewBox="0 0 ${size + 4} ${size + 4}" width="100%" height="100%" role="img" aria-label="Kode QRIS Dynamic">
      <rect width="${size + 4}" height="${size + 4}" fill="#ffffff"/>
      ${rects.join('')}
    </svg>
  `;
}

function formatCountdown(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds || 0)));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return {
    clock: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
    spoken:
      mins > 0
        ? `QRIS kedaluwarsa dalam ${mins} menit ${secs} detik`
        : `QRIS kedaluwarsa dalam ${secs} detik`,
  };
}

function computeClientRemainingSeconds(order) {
  if (!order?.qris?.expiresAt || order.paymentStatus !== 'PENDING') return 0;
  const expMs = Date.parse(order.qris.expiresAt);
  if (!Number.isFinite(expMs)) return 0;
  const approxServerNow = Date.now() + activeState.serverOffsetMs;
  return Math.max(0, Math.ceil((expMs - approxServerNow) / 1000));
}

function ensureModalElement() {
  let el = document.getElementById(MODAL_ID);
  if (el) return el;

  el = document.createElement('div');
  el.className = 'modal-backdrop';
  el.id = MODAL_ID;
  el.innerHTML = `
    <div class="modal qris-modal" role="dialog" aria-modal="true" aria-labelledby="qris-modal-title">
      <div class="modal__header">
        <div>
          <p class="qris-modal__kicker" id="qris-modal-txcode">Transaksi</p>
          <h3 class="modal__title" id="qris-modal-title">Pembayaran QRIS</h3>
        </div>
        <button type="button" class="btn btn--ghost btn--icon" id="qris-modal-close" aria-label="Tutup dialog">✕</button>
      </div>
      <div class="modal__body" id="qris-modal-body"></div>
    </div>
  `;
  document.body.appendChild(el);

  el.querySelector('#qris-modal-close').addEventListener('click', closeQrisPaymentModal);
  el.addEventListener('click', (e) => {
    if (e.target === el) closeQrisPaymentModal();
  });
  return el;
}

function stopTimers() {
  if (activeState.countdownTimer) {
    clearInterval(activeState.countdownTimer);
    activeState.countdownTimer = null;
  }
  if (activeState.pollTimer) {
    clearInterval(activeState.pollTimer);
    activeState.pollTimer = null;
  }
}

export function closeQrisPaymentModal() {
  stopTimers();
  const el = document.getElementById(MODAL_ID);
  if (el) {
    el.classList.remove('is-open');
    document.body.style.overflow = '';
  }
}

function updateCountdownDom() {
  const order = activeState.order;
  if (!order || order.paymentStatus !== 'PENDING') return;

  const remaining = computeClientRemainingSeconds(order);
  const clockEl = document.getElementById('qris-countdown-clock');
  const textEl = document.getElementById('qris-countdown-text');
  const { clock, spoken } = formatCountdown(remaining);
  if (clockEl) clockEl.textContent = clock;
  if (textEl) textEl.textContent = spoken;

  if (remaining <= 0) {
    pollStatusNow();
  }
}

async function pollStatusNow() {
  if (!activeState.order || activeState.busy) return;
  try {
    const { data } = await ordersApi.paymentStatus(activeState.order.id);
    if (data?.serverTime) {
      activeState.serverOffsetMs = Date.parse(data.serverTime) - Date.now();
    }
    if (data?.order) {
      applyOrderUpdate(data.order);
    }
  } catch {
    // Abaikan gangguan jaringan sementara saat polling
  }
}

function startTimersIfNeeded() {
  stopTimers();
  const order = activeState.order;
  if (!order) return;

  if (order.paymentStatus === 'PENDING') {
    activeState.countdownTimer = setInterval(updateCountdownDom, 1000);
    activeState.pollTimer = setInterval(pollStatusNow, POLL_INTERVAL_MS);
  } else if (order.paymentStatus === 'VERIFYING') {
    activeState.pollTimer = setInterval(pollStatusNow, 5000);
  }
}

function applyOrderUpdate(nextOrder) {
  const prevStatus = activeState.order?.paymentStatus;
  activeState.order = nextOrder;
  renderModalBody();
  startTimersIfNeeded();

  if (activeState.onChange && prevStatus !== nextOrder.paymentStatus) {
    activeState.onChange(nextOrder);
  }

  if (nextOrder.paymentStatus === 'PAID' && !activeState.paidNotified) {
    activeState.paidNotified = true;
    showToast('Pembayaran QRIS berhasil terkonfirmasi!', 'success');
    if (activeState.onPaid) {
      activeState.onPaid(nextOrder);
    }
  }
}

function renderSimulatorPanel(order) {
  if (order.paymentStatus === 'PAID' || order.paymentStatus === 'CANCELLED') return '';

  const qrUrl = order.qris?.qrImageUrl || '';
  if (order.qris?.provider === 'midtrans' && qrUrl.includes('sandbox.midtrans.com')) {
    return `
      <details class="qris-sim-box" open>
        <summary>Cara Bayar Uji Midtrans Sandbox</summary>
        <p class="text-muted" style="margin-top:6px;line-height:1.45">
          QR Sandbox tidak dipindai aplikasi bank asli. Salin URL QR di bawah lalu tempel ke
          <strong>Midtrans QRIS Simulator</strong> untuk simulasi scan &amp; bayar:
        </p>
        <div class="qris-sim-box__actions">
          <button type="button" class="btn btn--outline btn--sm" id="btn-copy-midtrans-qr" data-qr-url="${escapeHtml(qrUrl)}">
            Salin URL Gambar QRIS
          </button>
          <a href="https://simulator.sandbox.midtrans.com/v2/qris/index" target="_blank" rel="noopener noreferrer" class="btn btn--secondary btn--sm">
            Buka Simulator Midtrans <span class="btn__arrow btn__arrow--diag" aria-hidden="true">↗</span>
          </a>
        </div>
      </details>
    `;
  }

  if (order.qris?.provider !== 'simulator') return '';

  return `
    <details class="qris-sim-box">
      <summary>Panel Uji Sandbox QRIS (Tanpa Uang Sungguhan)</summary>
      <div class="qris-sim-box__actions">
        <button type="button" class="btn btn--secondary btn--sm" data-qris-sim="pay" ${activeState.busy ? 'disabled' : ''}>
          Simulasikan Pembeli Bayar (Webhook)
        </button>
        ${
          order.paymentStatus === 'PENDING'
            ? `
          <button type="button" class="btn btn--outline btn--sm" data-qris-sim="late_paid_expired" ${activeState.busy ? 'disabled' : ''}>
            Simulasikan Bayar Masuk + QRIS Kedaluwarsa
          </button>
          <button type="button" class="btn btn--outline btn--sm" data-qris-sim="expire_now" ${activeState.busy ? 'disabled' : ''}>
            Simulasikan Waktu 5 Menit Habis
          </button>
        `
            : ''
        }
      </div>
    </details>
  `;
}

function renderModalBody() {
  const order = activeState.order;
  const bodyEl = document.getElementById('qris-modal-body');
  const txCodeEl = document.getElementById('qris-modal-txcode');
  if (!order || !bodyEl) return;

  const txCode = order.transactionCode || `TRX-${String(order.id).slice(0, 6).toUpperCase()}`;
  if (txCodeEl) {
    const attemptNo = order.qris?.attemptNumber || 1;
    txCodeEl.textContent =
      attemptNo > 1 ? `Transaksi ${txCode} · QRIS #${attemptNo}` : `Transaksi ${txCode}`;
  }

  const pStatus = String(order.paymentStatus || 'PENDING').toUpperCase();
  const meta = STATUS_META[pStatus] || STATUS_META.PENDING;
  const itemsSummary = (order.items || [])
    .map((i) => `${escapeHtml(i.name)} ×${i.quantity}`)
    .join(' + ');

  let stageHtml = '';

  if (pStatus === 'PENDING') {
    const remaining = computeClientRemainingSeconds(order);
    const { clock, spoken } = formatCountdown(remaining);
    const qrVisual = order.qris?.qrImageUrl
      ? `<img src="${escapeHtml(order.qris.qrImageUrl)}" alt="Kode QRIS Dynamic" />`
      : renderDeterministicQrSvg(order.qris?.qrString || txCode);

    stageHtml = `
      <div class="qris-stage qris-stage--pending">
        <div class="qris-code-card">
          <div class="qris-code-card__head">
            <span>QRIS Dynamic</span>
            <span>Masa berlaku 5 menit</span>
          </div>
          <div class="qris-code-card__frame">${qrVisual}</div>
          <div class="qris-code-card__caption">Scan menggunakan Mobile Banking, GoPay, DANA, OVO, atau ShopeePay</div>
        </div>

        <div class="qris-timer-box">
          <div class="qris-timer-box__clock" id="qris-countdown-clock">${clock}</div>
          <div class="qris-timer-box__label" id="qris-countdown-text">${escapeHtml(spoken)}</div>
        </div>

        <div class="qris-auto-note">
          <span class="qris-pulse-dot" aria-hidden="true"></span>
          <span>Menunggu konfirmasi pembayaran… Status diperbarui otomatis tanpa perlu refresh halaman.</span>
        </div>

        <div class="qris-meta-grid">
          <div><span>ID Transaksi</span><strong>${escapeHtml(txCode)}</strong></div>
          <div><span>Masa berlaku</span><strong>5 menit</strong></div>
        </div>

        <div class="qris-actions">
          <button type="button" class="btn btn--outline btn--sm" id="btn-qris-reconcile" ${activeState.busy ? 'disabled' : ''}>
            Cek Status Sekarang
          </button>
          <button type="button" class="btn btn--ghost btn--sm" id="btn-qris-cancel" style="color:var(--color-danger)" ${activeState.busy ? 'disabled' : ''}>
            Batalkan Transaksi
          </button>
        </div>
      </div>
    `;
  } else if (pStatus === 'EXPIRED') {
    stageHtml = `
      <div class="qris-stage qris-stage--expired">
        <div class="qris-expired-card">
          <div class="qris-expired-card__tag">QRIS EXPIRED</div>
          <h4 class="qris-expired-card__title">QRIS Kedaluwarsa</h4>
          <p class="qris-expired-card__desc">
            Waktu pembayaran 5 menit telah berakhir. Apakah pembayaran sudah berhasil dilakukan?
          </p>
          <div class="qris-expired-card__summary">
            <div>
              <div class="font-semibold">Pembayaran belum terkonfirmasi</div>
              <div class="text-muted" style="font-size:0.78rem">${formatCurrency(order.total)} · ${escapeHtml(txCode)}</div>
            </div>
            <span class="badge badge--warning">Perlu pengecekan</span>
          </div>
        </div>

        <div class="qris-actions qris-actions--stack">
          <button type="button" class="btn btn--primary w-full" id="btn-qris-reconcile" ${activeState.busy ? 'disabled' : ''}>
            ${activeState.busy ? 'Memeriksa ke Payment Gateway…' : 'Update Payment Info'}
          </button>
          <small class="text-muted text-center" style="font-size:0.75rem">
            Memeriksa status pembayaran terbaru dari payment gateway jika notifikasi webhook terlambat.
          </small>
          <div class="flex gap-2 justify-between" style="margin-top:6px;flex-wrap:wrap">
            <button type="button" class="btn btn--outline" style="flex:1" id="btn-qris-regenerate" ${activeState.busy ? 'disabled' : ''}>
              Buat QRIS Baru (5 Menit)
            </button>
            <button type="button" class="btn btn--ghost" id="btn-qris-cancel" style="color:var(--color-danger)" ${activeState.busy ? 'disabled' : ''}>
              Batalkan
            </button>
          </div>
        </div>
      </div>
    `;
  } else if (pStatus === 'VERIFYING') {
    stageHtml = `
      <div class="qris-stage qris-stage--verifying">
        <div class="qris-expired-card" style="border-left-color:var(--forest)">
          <div class="qris-expired-card__tag" style="color:var(--forest)">VERIFYING</div>
          <h4 class="qris-expired-card__title">Memverifikasi Status Pembayaran</h4>
          <p class="qris-expired-card__desc">
            Payment gateway masih memproses atau belum dapat memastikan status akhir transaksi ini.
            Jangan membuat pembayaran baru terlebih dahulu agar tidak tercatat dua kali.
          </p>
        </div>
        <div class="qris-actions qris-actions--stack">
          <button type="button" class="btn btn--primary w-full" id="btn-qris-reconcile" ${activeState.busy ? 'disabled' : ''}>
            ${activeState.busy ? 'Memeriksa ulang…' : 'Update Payment Info'}
          </button>
        </div>
      </div>
    `;
  } else if (pStatus === 'PAID') {
    const paidVia =
      order.verifiedVia === 'reconciliation'
        ? 'Terverifikasi via Rekonsiliasi (Update Payment Info)'
        : 'Terverifikasi otomatis via Webhook';
    stageHtml = `
      <div class="qris-stage qris-stage--paid">
        <div class="qris-paid-card">
          <div class="qris-paid-card__badge">PAID</div>
          <h4 class="qris-paid-card__title">Pembayaran Berhasil!</h4>
          <p class="qris-paid-card__desc">
            Stok produk telah dikurangi dan pemasukan arus kas telah tercatat secara otomatis.
          </p>
          <div class="qris-meta-grid" style="margin-top:12px">
            <div><span>ID Transaksi</span><strong>${escapeHtml(txCode)}</strong></div>
            <div><span>Konfirmasi</span><strong>${escapeHtml(paidVia)}</strong></div>
          </div>
        </div>
        <div class="qris-actions">
          <button type="button" class="btn btn--primary w-full" id="btn-qris-done">Selesai</button>
        </div>
      </div>
    `;
  } else {
    stageHtml = `
      <div class="qris-stage">
        <div class="qris-expired-card">
          <h4 class="qris-expired-card__title">${pStatus === 'CANCELLED' ? 'Transaksi Dibatalkan' : 'Pembayaran Gagal'}</h4>
          <p class="qris-expired-card__desc">
            ${
              pStatus === 'CANCELLED'
                ? 'Transaksi ini telah dibatalkan. Stok tidak dikurangi.'
                : 'Pembayaran ditolak oleh penyedia pembayaran. Anda dapat membuat QRIS baru.'
            }
          </p>
        </div>
        <div class="qris-actions">
          ${
            pStatus === 'FAILED'
              ? `<button type="button" class="btn btn--primary" id="btn-qris-regenerate" ${activeState.busy ? 'disabled' : ''}>Buat QRIS Baru</button>`
              : ''
          }
          <button type="button" class="btn btn--outline" id="btn-qris-done">Tutup</button>
        </div>
      </div>
    `;
  }

  bodyEl.innerHTML = `
    <div class="qris-summary-top">
      <div class="flex items-center justify-between gap-2" style="flex-wrap:wrap">
        <span class="badge ${meta.badge}">${escapeHtml(meta.label)}</span>
        <span class="text-muted" style="font-size:0.76rem">Total Tagihan</span>
      </div>
      <div class="qris-summary-top__amount">${formatCurrency(order.total)}</div>
      <div class="qris-summary-top__items">${itemsSummary}</div>
    </div>
    ${stageHtml}
    ${renderSimulatorPanel(order)}
  `;

  bodyEl.querySelector('#btn-qris-done')?.addEventListener('click', closeQrisPaymentModal);

  bodyEl.querySelector('#btn-copy-midtrans-qr')?.addEventListener('click', async (e) => {
    const url = e.currentTarget.dataset.qrUrl;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      showToast('URL Gambar QRIS disalin! Tempel di Midtrans QRIS Simulator.', 'success');
    } catch {
      window.prompt('Salin URL Gambar QRIS ini:', url);
    }
  });

  bodyEl.querySelector('#btn-qris-reconcile')?.addEventListener('click', async () => {
    if (activeState.busy) return;
    activeState.busy = true;
    renderModalBody();
    try {
      const { data } = await ordersApi.reconcilePayment(order.id);
      activeState.busy = false;
      if (data?.order) {
        applyOrderUpdate(data.order);
        if (data.order.paymentStatus === 'EXPIRED') {
          showToast('Belum ada pembayaran masuk di payment gateway (tetap EXPIRED)', 'error');
        } else if (data.order.paymentStatus === 'VERIFYING') {
          showToast('Gateway sedang memverifikasi pembayaran (VERIFYING)', 'info');
        }
      }
    } catch (err) {
      activeState.busy = false;
      renderModalBody();
      showToast(err.message || 'Gagal memeriksa status pembayaran', 'error');
    }
  });

  bodyEl.querySelector('#btn-qris-regenerate')?.addEventListener('click', async () => {
    if (activeState.busy) return;
    activeState.busy = true;
    renderModalBody();
    try {
      const { data } = await ordersApi.regenerateQris(order.id);
      activeState.busy = false;
      if (data?.alreadyPaid && data?.order) {
        applyOrderUpdate(data.order);
        showToast('Pembayaran sebelumnya ternyata sudah berhasil (PAID)!', 'success');
        return;
      }
      if (data?.order) {
        applyOrderUpdate(data.order);
        showToast('QRIS Dynamic baru (5 menit) berhasil dibuat', 'success');
      }
    } catch (err) {
      activeState.busy = false;
      renderModalBody();
      showToast(err.message || 'Gagal membuat QRIS baru', 'error');
    }
  });

  bodyEl.querySelector('#btn-qris-cancel')?.addEventListener('click', async () => {
    if (activeState.busy) return;
    if (!confirm('Batalkan transaksi QRIS ini?')) return;
    activeState.busy = true;
    renderModalBody();
    try {
      const { data } = await ordersApi.updateStatus(
        order.id,
        'cancelled',
        'Transaksi QRIS dibatalkan sebelum pelunasan'
      );
      activeState.busy = false;
      if (data) applyOrderUpdate(data);
      showToast('Transaksi QRIS dibatalkan', 'info');
    } catch (err) {
      activeState.busy = false;
      renderModalBody();
      showToast(err.message || 'Gagal membatalkan transaksi', 'error');
    }
  });

  bodyEl.querySelectorAll('[data-qris-sim]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (activeState.busy) return;
      const mode = btn.dataset.qrisSim;
      activeState.busy = true;
      renderModalBody();
      try {
        let updated = null;
        if (mode === 'late_paid_expired') {
          await paymentsApi.simulate(order.id, 'pay_delayed_webhook');
          const res = await paymentsApi.simulate(order.id, 'expire_now');
          updated = res.data;
          showToast(
            'Simulasi aktif: Pembeli sudah bayar, namun QRIS terlanjur kedaluwarsa. Klik "Update Payment Info"!',
            'info'
          );
        } else {
          const res = await paymentsApi.simulate(order.id, mode);
          updated = res.data;
        }
        activeState.busy = false;
        if (updated) applyOrderUpdate(updated);
      } catch (err) {
        activeState.busy = false;
        renderModalBody();
        showToast(err.message || 'Simulasi gagal', 'error');
      }
    });
  });
}

export function openQrisPaymentModal(order, { onPaid = null, onChange = null } = {}) {
  const el = ensureModalElement();
  activeState = {
    order,
    serverOffsetMs: 0,
    countdownTimer: null,
    pollTimer: null,
    busy: false,
    paidNotified: order?.paymentStatus === 'PAID',
    onPaid,
    onChange,
  };

  renderModalBody();
  el.classList.add('is-open');
  document.body.style.overflow = 'hidden';
  startTimersIfNeeded();
}
