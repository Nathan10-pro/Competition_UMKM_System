
/**
 * KaryaLoka Login UI
 * Hanya mengatur tampilan password.
 * Tidak mengubah proses Firebase, session, redirect,
 * reset password, atau target tombol lainnya.
 */

const passwordInput = document.getElementById('password');
const togglePassword = document.getElementById('toggle-password');

if (passwordInput && togglePassword) {
  togglePassword.addEventListener('click', () => {
    const isPasswordHidden = passwordInput.type === 'password';

    // Ubah tipe input
    passwordInput.type = isPasswordHidden ? 'text' : 'password';

    // Ubah ikon mata
    togglePassword.classList.toggle(
      'is-visible',
      isPasswordHidden
    );

    // Accessibility state
    togglePassword.setAttribute(
      'aria-pressed',
      String(isPasswordHidden)
    );

    togglePassword.setAttribute(
      'aria-label',
      isPasswordHidden
        ? 'Sembunyikan password'
        : 'Tampilkan password'
    );

    togglePassword.setAttribute(
      'title',
      isPasswordHidden
        ? 'Sembunyikan password'
        : 'Tampilkan password'
    );
  });
}
