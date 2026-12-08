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
  const stock = Number(product.stock);
  const quantity = Number(qty);
  if (
    !Number.isSafeInteger(stock) ||
    stock < 0 ||
    !Number.isSafeInteger(quantity) ||
    quantity <= 0 ||
    product.purchasable === false
  ) {
    return false;
  }

  const cart = getCart();
  const existing = cart.find((i) => i.productId === product.id);
  const existingQuantity =
    existing && Number.isSafeInteger(existing.quantity) ? Math.max(0, existing.quantity) : 0;
  const availableStock = Math.max(0, stock - existingQuantity);

  if (existing) {
    existing.quantity = Math.min(existingQuantity, stock);
    existing.stock = stock;
  }
  if (quantity > availableStock) {
    if (existing && existing.quantity === 0) {
      cart.splice(cart.indexOf(existing), 1);
    }
    saveCart(cart);
    return false;
  }

  if (existing) {
    existing.quantity += quantity;
  } else {
    cart.push({
      productId: product.id,
      name: product.name,
      price: product.price,
      quantity,
      stock,
      merchantId: product.merchantId,
    });
  }
  saveCart(cart);
  return true;
}

export function updateQty(productId, quantity) {
  if (!Number.isSafeInteger(quantity)) return getCart();
  let cart = getCart();
  if (quantity <= 0) {
    cart = cart.filter((i) => i.productId !== productId);
  } else {
    const item = cart.find((i) => i.productId === productId);
    if (item) {
      const stock = Number(item.stock);
      if (quantity <= item.quantity || (Number.isSafeInteger(stock) && quantity <= stock)) {
        item.quantity = quantity;
      } else {
        return cart;
      }
    }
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
