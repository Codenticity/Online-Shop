// frontend/js/store.js
// ─────────────────────────────────────────────────────────────────────────────
// Vanilla JS state management.
// - Cart persists in localStorage across page reloads.
// - An event bus lets any component react to state changes without coupling.
//
// Usage:
//   import { cart, auth, bus } from './store.js';
//   cart.add(product, quantity);
//   bus.on('cart:updated', () => updateCartIcon());
// ─────────────────────────────────────────────────────────────────────────────

// ── Event bus ─────────────────────────────────────────────────────────────
const listeners = {};

export const bus = {
  on(event, fn) {
    if (!listeners[event]) listeners[event] = [];
    listeners[event].push(fn);
  },
  off(event, fn) {
    if (!listeners[event]) return;
    listeners[event] = listeners[event].filter(f => f !== fn);
  },
  emit(event, data) {
    (listeners[event] || []).forEach(fn => fn(data));
  },
};

// ── Cart ──────────────────────────────────────────────────────────────────
// Items shape: [{ id, name, slug, price, image_url, stock, quantity }]
function loadCart() {
  try {
    return JSON.parse(localStorage.getItem('cart') || '[]');
  } catch {
    return [];
  }
}

function saveCart(items) {
  localStorage.setItem('cart', JSON.stringify(items));
  bus.emit('cart:updated', items);
}

export const cart = {
  items() {
    return loadCart();
  },

  count() {
    return loadCart().reduce((sum, i) => sum + i.quantity, 0);
  },

  total() {
    return loadCart().reduce((sum, i) => sum + i.price * i.quantity, 0);
  },

  add(product, quantity = 1) {
    const items = loadCart();
    const existing = items.find(i => i.id === product.id);

    if (existing) {
      // Respect stock ceiling
      const newQty = Math.min(existing.quantity + quantity, product.stock);
      if (newQty === existing.quantity) {
        bus.emit('cart:max-stock', product);
        return;
      }
      existing.quantity = newQty;
    } else {
      if (product.stock === 0) {
        bus.emit('cart:out-of-stock', product);
        return;
      }
      items.push({
        id:        product.id,
        name:      product.name,
        slug:      product.slug,
        price:     product.price,
        image_url: product.image_url,
        stock:     product.stock,
        quantity:  Math.min(quantity, product.stock),
      });
    }

    saveCart(items);
    bus.emit('cart:item-added', product);
  },

  remove(productId) {
    saveCart(loadCart().filter(i => i.id !== productId));
  },

  updateQuantity(productId, quantity) {
    const items = loadCart();
    const item  = items.find(i => i.id === productId);
    if (!item) return;

    if (quantity <= 0) {
      return this.remove(productId);
    }
    item.quantity = Math.min(quantity, item.stock);
    saveCart(items);
  },

  clear() {
    saveCart([]);
  },

  // Refresh stock values from latest API data (call before checkout)
  syncStock(freshProducts) {
    const items = loadCart();
    let changed = false;

    for (const item of items) {
      const fresh = freshProducts.find(p => p.id === item.id);
      if (!fresh || fresh.stock === 0) {
        // Product gone or out of stock — remove from cart
        saveCart(items.filter(i => i.id !== item.id));
        bus.emit('cart:item-removed-oos', item);
        changed = true;
      } else if (item.quantity > fresh.stock) {
        item.quantity = fresh.stock;
        item.stock = fresh.stock;
        changed = true;
      } else {
        item.stock = fresh.stock;
      }
    }

    if (changed) saveCart(items);
  },
};

// ── Auth state ────────────────────────────────────────────────────────────
export const authState = {
  token() {
    return localStorage.getItem('token');
  },

  user() {
    try {
      return JSON.parse(localStorage.getItem('user') || 'null');
    } catch {
      return null;
    }
  },

  isLoggedIn() {
    return !!this.token();
  },

  isAdmin() {
    return this.user()?.role === 'admin';
  },

  set(token, user) {
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(user));
    bus.emit('auth:login', user);
  },

  clear() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    bus.emit('auth:logout');
  },
};