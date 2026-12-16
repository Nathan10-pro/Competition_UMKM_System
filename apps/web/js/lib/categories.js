export const CANONICAL_CATEGORIES = [
  'Kuliner',
  'Kriya',
  'Fesyen',
  'Agro',
  'Kecantikan',
  'Umum',
];

const CATEGORY_ALIASES = {
  kuliner: 'Kuliner',
  makanan: 'Kuliner',
  minuman: 'Kuliner',
  kriya: 'Kriya',
  kerajinan: 'Kriya',
  fesyen: 'Fesyen',
  fashion: 'Fesyen',
  agro: 'Agro',
  kecantikan: 'Kecantikan',
  umum: 'Umum',
};

export function normalizeCategory(raw) {
  const key = String(raw || '').trim().toLowerCase();
  return CATEGORY_ALIASES[key] || 'Umum';
}
