/* Animasi daftar saran kota (Daftar > UMKM).
 * - Muncul hanya setelah ada ketikan (aturannya tetap di register.js: minimal 2 huruf).
 * - Buka: bagian di bawahnya turun dengan sedikit mantul.
 * - Tutup: naik halus. Tinggi daftar berubah halus saat hasil saran berubah.
 * Logika register.js tidak diubah; file ini cuma mengamati #city-list. */
(function () {
  var list = document.getElementById('city-list');
  var pop = document.getElementById('city-pop');
  if (!list || !pop || !pop.animate) return;

  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var wasOpen = !list.hidden;
  var lastH = 0;
  var current = null;

  // Hentikan animasi yang sedang jalan dan kembalikan tinggi yang sedang terlihat.
  function stop() {
    var seen = current ? pop.offsetHeight : null;
    if (current) { current.cancel(); current = null; }
    pop.classList.remove('is-closing');
    return seen;
  }

  function run(frames, ms, easing, closing) {
    pop.classList.add('is-animating');
    if (closing) pop.classList.add('is-closing');
    var a = pop.animate(frames, { duration: ms, easing: easing });
    current = a;
    a.onfinish = function () {
      if (current !== a) return;
      current = null;
      pop.classList.remove('is-animating', 'is-closing');
      lastH = list.hidden ? 0 : pop.offsetHeight;
    };
    a.oncancel = function () {};
  }

  // MutationObserver jalan sebelum frame digambar, jadi tidak ada kedip.
  new MutationObserver(function () {
    var open = !list.hidden;
    var from = stop();

    if (open && !wasOpen) {
      // register.js menutup lalu membuka lagi saat mengetik: itu bukan "buka" baru
      wasOpen = true;
      var h = pop.offsetHeight;
      lastH = h;
      if (reduce) return;
      run([
        { height: (from === null ? 0 : from) + 'px' },
        { height: h * 1.14 + 'px', offset: 0.55 },
        { height: h * 0.975 + 'px', offset: 0.78 },
        { height: h + 'px' }
      ], 520, 'cubic-bezier(0.3, 0.7, 0.4, 1)');
    } else if (!open && wasOpen) {
      wasOpen = false;
      var start = from === null ? lastH : from;
      lastH = 0;
      if (reduce || !start) return;
      run([{ height: start + 'px' }, { height: '0px' }], 260, 'cubic-bezier(0.4, 0, 0.2, 1)', true);
    } else if (open) {
      // masih terbuka, hasil saran berubah
      var next = pop.offsetHeight;
      var begin = from === null ? lastH : from;
      lastH = next;
      if (reduce || !begin || begin === next) return;
      run([{ height: begin + 'px' }, { height: next + 'px' }], 200, 'ease-out');
    }
  }).observe(list, { attributes: true, attributeFilter: ['hidden'], childList: true });
})();
