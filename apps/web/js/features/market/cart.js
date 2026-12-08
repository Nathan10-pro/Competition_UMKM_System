/**
 * Simple localStorage cart
 */
const KEY = 'karyaloka_cart';

export function getCart() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || [];
  } catch {
    return [];
  }
}

export function saveCart(items) {
  localStorage.setItem(KEY, JSON.stringify(items));
}

export function addToCart(product, qty = 1) {
  const cart = getCart();
  const existing = cart.find((i) => i.productId === product.id);
  if (existing) {
    existing.quantity += qty;
  } else {
    cart.push({
      productId: product.id,
      name: product.name,
      price: product.price,
      quantity: qty,
      merchantId: product.merchantId,
    });
  }
  saveCart(cart);
  return cart;
}

export function updateQty(productId, quantity) {
  let cart = getCart();
  if (quantity <= 0) {
    cart = cart.filter((i) => i.productId !== productId);
  } else {
    const item = cart.find((i) => i.productId === productId);
    if (item) item.quantity = quantity;
  }
  saveCart(cart);
  return cart;
}

export function clearCart() {
  localStorage.removeItem(KEY);
}

export function removeCartItems(productIds) {
  const removed = new Set(productIds);
  saveCart(getCart().filter((item) => !removed.has(item.productId)));
}

export function cartCount() {
  return getCart().reduce((s, i) => s + i.quantity, 0);
}

export function cartTotal() {
  return getCart().reduce((s, i) => s + i.price * i.quantity, 0);
}
