/* Slide antar halaman Masuk <-> Daftar.
 * Dimuat sebagai script biasa (bukan module) di <head> supaya kelas "masuk"
 * terpasang sebelum halaman pertama kali digambar (tanpa kedip).
 *
 * Alur: klik tab -> kotak form meluncur keluar + indikator tab bergeser ->
 * pindah halaman -> kotak form halaman tujuan meluncur masuk dari sisi yang sama. */
(function () {
  var KEY = 'auth-slide-dir';
  var root = document.documentElement;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // 1) Halaman baru: baca arah dari halaman sebelumnya, lalu mainkan animasi masuk.
  var dir = null;
  try {
    dir = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
  } catch (e) {}
  if (dir === 'left' || dir === 'right') {
    root.classList.add('auth-enter-from-' + (dir === 'left' ? 'right' : 'left'));
  }

  // 2) Klik tab: animasi keluar, baru pindah.
  document.addEventListener('DOMContentLoaded', function () {
    var nav = document.querySelector('.auth-switch');
    var box = document.querySelector('.auth-box');
    if (!nav || !box) return;
    var busy = false;

    nav.addEventListener('click', function (e) {
      var link = e.target.closest('a');
      if (!link || busy) return;
      if (link.getAttribute('aria-current') === 'page') { e.preventDefault(); return; }
      // biarkan ctrl/cmd/shift-klik, klik tengah, dan buka-di-tab-baru bekerja normal
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (reduce) return;

      e.preventDefault();
      busy = true;

      var links = Array.prototype.slice.call(nav.querySelectorAll('a'));
      // tab kedua (Daftar) ada di kanan: form lama keluar ke kiri, yang baru masuk dari kanan
      var goingRight = links.indexOf(link) > links.indexOf(nav.querySelector('[aria-current="page"]'));
      var out = goingRight ? 'left' : 'right';

      links.forEach(function (a) {
        if (a === link) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      });
      box.classList.add('is-leaving-' + out);

      var go = function () {
        try { sessionStorage.setItem(KEY, out); } catch (err) {}
        window.location.href = link.href;
      };
      var done = false;
      var once = function () { if (!done) { done = true; go(); } };
      box.addEventListener('animationend', once, { once: true });
      setTimeout(once, 400); // jaga-jaga kalau animationend tidak terpanggil
    });
  });

  // Tombol Kembali/Maju browser dari bfcache: bersihkan sisa animasi keluar.
  window.addEventListener('pageshow', function (e) {
    if (!e.persisted) return;
    var box = document.querySelector('.auth-box');
    if (box) box.classList.remove('is-leaving-left', 'is-leaving-right');
    root.classList.remove('auth-enter-from-left', 'auth-enter-from-right');
  });
})();
