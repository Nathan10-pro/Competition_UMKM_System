export function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatStockPill(product) {
  const stock = Math.max(0, Number(product.stock || 0));
  const minAlert = Number(product.minStockAlert ?? 5);
  const unit = escapeHtml(product.unit || 'pcs');

  if (stock <= 0) {
    return '<span class="stock-pill stock-pill--empty">Stok Habis</span>';
  }
  if (stock <= minAlert) {
    return `<span class="stock-pill stock-pill--low">Sisa ${stock} ${unit}</span>`;
  }
  return `<span class="stock-pill stock-pill--ok">Sisa ${stock} ${unit}</span>`;
}
