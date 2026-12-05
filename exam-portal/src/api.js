const configuredBase = String(
  import.meta.env.PROD ? '/api' : import.meta.env.VITE_API_BASE_URL || '/api'
).trim().replace(/\/+$/, '');
const API_BASE = configuredBase.endsWith('/api') ? configuredBase : `${configuredBase}/api`;

export const apiRequest = async (path, options = {}) => {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
    body: options.body && typeof options.body !== 'string'
      ? JSON.stringify(options.body)
      : options.body,
  });

  if (response.status === 204) return null;
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.message || `Request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return payload;
};

export const fetchSession = () => apiRequest('/auth/session');
export const login = (credentials) => apiRequest('/auth/login', {
  method: 'POST',
  body: credentials,
});
export const logout = () => apiRequest('/auth/logout', { method: 'POST' });
