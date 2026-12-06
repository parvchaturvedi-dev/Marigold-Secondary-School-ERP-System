const configuredBase = String(import.meta.env.VITE_API_BASE_URL || '/api').trim().replace(/\/+$/, '');
const API_BASE = configuredBase.endsWith('/api') ? configuredBase : `${configuredBase}/api`;
export const API_ORIGIN = API_BASE.startsWith('http')
  ? API_BASE.replace(/\/api\/?$/, '')
  : (typeof window !== 'undefined' ? window.location.origin : '');
const STUDENT_TOKEN_KEY = 'mgps_scholarship_student_token';

export const getStudentAccessToken = () => sessionStorage.getItem(STUDENT_TOKEN_KEY);

export const setStudentAccessToken = (token) => {
  if (!token) throw new Error('The exam sign-in did not return an access token.');
  sessionStorage.setItem(STUDENT_TOKEN_KEY, token);
};

export const clearStudentAccessToken = () => {
  sessionStorage.removeItem(STUDENT_TOKEN_KEY);
};

export const apiRequest = async (path, options = {}) => {
  const token = sessionStorage.getItem(STUDENT_TOKEN_KEY);
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: 'omit',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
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
