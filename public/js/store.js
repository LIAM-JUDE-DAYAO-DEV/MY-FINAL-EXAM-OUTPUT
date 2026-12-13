window.DartZoneStore = (() => {
 const CART_KEY = 'dartzoneCart';
 const money = n => new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(Number(n) || 0);
 function cart() {
  try {
   const value = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
   return Array.isArray(value) ? value.filter(item => item && typeof item.id === 'string' && Number.isInteger(Number(item.quantity)) && Number(item.quantity) > 0) : [];
  } catch { return []; }
 }
 function clearCart() { localStorage.removeItem(CART_KEY); }
 const OFFLINE = 'Cannot reach the DartZone server. Run "npm start" and open http://localhost:3000 (not Live Server or a double-clicked file).';
 async function api(url, options = {}) {
  if (location.protocol === 'file:') throw new Error(OFFLINE);
  const method = String(options.method || 'GET').toUpperCase();
  const headers = { ...(options.headers || {}) };
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
   const csrfResponse = await fetch('/api/security/csrf', { credentials: 'same-origin', cache: 'no-store' });
   if (csrfResponse.status === 404 || csrfResponse.status === 405) throw new Error(OFFLINE);
   const csrfData = await csrfResponse.json().catch(() => ({}));
   if (!csrfResponse.ok || !csrfData.token) throw new Error('Your session could not be verified. Refresh the page and try again.');
   headers['X-CSRF-Token'] = csrfData.token;
  }
  if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const response = await fetch(url, { ...options, method, headers, credentials: 'same-origin' });
  if (!(response.headers.get('content-type') || '').includes('application/json') && (response.status === 404 || response.status === 405)) throw new Error(OFFLINE);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Request failed. Please try again.');
  return data;
 }
 return { money, cart, clearCart, api };
})();
