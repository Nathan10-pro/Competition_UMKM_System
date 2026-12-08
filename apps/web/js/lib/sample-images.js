export const SAMPLE_IMAGES = {
  kuliner: '/assets/samples/kuliner.svg',
  kriya: '/assets/samples/kriya.svg',
  fesyen: '/assets/samples/fesyen.svg',
  agro: '/assets/samples/agro.svg',
  kecantikan: '/assets/samples/kecantikan.svg',
  umum: '/assets/samples/umum.svg',
};

const CATEGORY_TO_SAMPLE = {
  kuliner: SAMPLE_IMAGES.kuliner,
  makanan: SAMPLE_IMAGES.kuliner,
  minuman: SAMPLE_IMAGES.kuliner,
  kriya: SAMPLE_IMAGES.kriya,
  kerajinan: SAMPLE_IMAGES.kriya,
  fesyen: SAMPLE_IMAGES.fesyen,
  fashion: SAMPLE_IMAGES.fesyen,
  agro: SAMPLE_IMAGES.agro,
  kecantikan: SAMPLE_IMAGES.kecantikan,
  umum: SAMPLE_IMAGES.umum,
};

const SAMPLE_PATH_RE = /^\/?assets\/samples\/[a-z0-9_-]+\.(svg|png|jpe?g|webp)$/i;

export function getSampleImageForCategory(category) {
  const key = String(category || '')
    .trim()
    .toLowerCase();
  return CATEGORY_TO_SAMPLE[key] || SAMPLE_IMAGES.umum;
}

export function resolveProductImageUrl(imageUrl, webBase = window.location.href) {
  const raw = String(imageUrl || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (SAMPLE_PATH_RE.test(raw)) {
    return new URL(raw.replace(/^\/+/, ''), webBase).href;
  }
  return '';
}
