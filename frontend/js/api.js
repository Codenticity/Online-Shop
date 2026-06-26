// frontend/js/api.js
// ─────────────────────────────────────────────────────────────────────────────
// Central API client with automatic silent token refresh.
//
// How token refresh works:
//   1. Every request attaches the short-lived access token (15 min).
//   2. If the server returns { code: 'TOKEN_EXPIRED' }, the client calls
//      POST /api/auth/refresh — the httpOnly cookie carries the refresh token
//      invisibly, so JS never touches it.
//   3. On success, the new access token is stored and the original request retried.
//   4. On failure (refresh token also expired), the user is redirected to login.
// ─────────────────────────────────────────────────────────────────────────────

export const BASE_URL = 'http://localhost:5000/api'; // change for production

let isRefreshing = false;
let refreshQueue = []; // requests waiting while a refresh is in flight

// ── Core request helper ────────────────────────────────────────────────────
async function request(method, path, body = null, requiresAuth = false, isRetry = false) {
  const headers = { 'Content-Type': 'application/json' };

  if (requiresAuth) {
    const token = localStorage.getItem('token');
    if (token) headers['Authorization'] = `Bearer ${token}`;
  }

  const options = { method, headers, credentials: 'include' }; // credentials for cookie
  if (body) options.body = JSON.stringify(body);

  const res  = await fetch(`${BASE_URL}${path}`, options);
  const data = await res.json();

  // ── Silent token refresh ─────────────────────────────────────────────────
  if (res.status === 401 && data.code === 'TOKEN_EXPIRED' && !isRetry) {
    if (isRefreshing) {
      // Queue this request until the refresh completes
      return new Promise((resolve, reject) => {
        refreshQueue.push({ resolve, reject, method, path, body, requiresAuth });
      });
    }

    isRefreshing = true;
    try {
      const refreshRes  = await fetch(`${BASE_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      const refreshData = await refreshRes.json();

      if (!refreshRes.ok) throw new Error('Refresh failed');

      // Save the new access token
      localStorage.setItem('token', refreshData.token);

      // Retry all queued requests with the new token
      refreshQueue.forEach(({ resolve, reject, method, path, body, requiresAuth }) => {
        request(method, path, body, requiresAuth, true).then(resolve).catch(reject);
      });
      refreshQueue = [];

      // Retry the original request
      return request(method, path, body, requiresAuth, true);
    } catch {
      // Refresh failed — session is dead, force re-login
      refreshQueue.forEach(({ reject }) => reject(new Error('Session expired.')));
      refreshQueue = [];
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.location.href = '/pages/account.html?session=expired';
      throw new Error('Session expired. Please log in again.');
    } finally {
      isRefreshing = false;
    }
  }

  if (!res.ok) {
    const err = new Error(data.error || 'Request failed');
    err.status = res.status;
    err.code   = data.code;
    throw err;
  }

  return data;
}

// ── Auth ───────────────────────────────────────────────────────────────────
export const auth = {
  login:         (email, password)       => request('POST', '/auth/login',          { email, password }),
  register:      (name, email, password) => request('POST', '/auth/register',       { name, email, password }),
  logout:        ()                      => request('POST', '/auth/logout',          null, true),
  me:            ()                      => request('GET',  '/auth/me',              null, true),
  updateProfile: (data)                  => request('PATCH','/auth/me',              data, true),
  changePassword:(current, next)         => request('PATCH','/auth/password',        { current_password: current, new_password: next }, true),
  forgotPassword:(email)                 => request('POST', '/auth/forgot-password', { email }),
  resetPassword: (email, token, pwd)     => request('POST', '/auth/reset-password',  { email, token, new_password: pwd }),
};

// ── Products ───────────────────────────────────────────────────────────────
export const products = {
  list:        (params = {}) => request('GET',   '/products?' + new URLSearchParams(params)),
  get:         (slug)        => request('GET',   `/products/${slug}`),
  categories:  ()            => request('GET',   '/products/categories/all'),
  create:      (data)        => request('POST',  '/products',             data, true),
  update:      (id, data)    => request('PATCH', `/products/${id}`,       data, true),
  updateStock: (id, stock)   => request('PATCH', `/products/${id}/stock`, { stock }, true),
  archive:     (id)          => request('DELETE',`/products/${id}`,       null, true),
};

// ── Orders ─────────────────────────────────────────────────────────────────
export const orders = {
  list:         (params = {}) => request('GET',   '/orders?' + new URLSearchParams(params), null, true),
  get:          (id)          => request('GET',   `/orders/${id}`, null, true),
  updateStatus: (id, status)  => request('PATCH', `/orders/${id}/status`, { status }, true),
};

// ── Checkout ───────────────────────────────────────────────────────────────
export const checkout = {
  createSession: (payload) => request('POST', '/stripe/create-session', payload),
};

// ── Settings ───────────────────────────────────────────────────────────────
export const settings = {
  get:    ()     => request('GET',   '/settings'),
  getAll: ()     => request('GET',   '/settings/all', null, true),
  update: (data) => request('PATCH', '/settings', data, true),
};

// ── Upload (multipart — not JSON) ──────────────────────────────────────────
export async function uploadImage(file) {
  const token = localStorage.getItem('token');
  const form  = new FormData();
  form.append('image', file);
  const res  = await fetch(`${BASE_URL}/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    credentials: 'include',
    body: form,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Upload failed');
  return data;
}