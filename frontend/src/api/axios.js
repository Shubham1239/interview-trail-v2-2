import axios from 'axios';

const baseURL = import.meta.env.VITE_API_BASE_URL || '/api';

/**
 * The one axios instance for the whole app — every api/ file imports
 * THIS, never axios directly, so the auth header and error shape stay
 * consistent everywhere.
 */
const axiosClient = axios.create({
  baseURL,
  headers: { 'Content-Type': 'application/json' },
  // [REFRESH TOKEN] Without this the browser will NOT send / store the refresh cookie
  // on cross-origin requests (frontend :5173 -> backend :5001).
  withCredentials: true,
});

// Filled in from App.jsx once Recoil is ready, so this file has no
// dependency on React and stays easy to test on its own.
let getToken = function defaultGetToken() {
  return null;
};
let onUnauthorized = function defaultOnUnauthorized() {};
// [REFRESH TOKEN] Called with { token, user } after a successful refresh so the
// app can store the new access token.
let onTokenRefreshed = function defaultOnTokenRefreshed() {};

export function configureAxiosClient(options) {
  if (options.getToken) getToken = options.getToken;
  if (options.onUnauthorized) onUnauthorized = options.onUnauthorized;
  if (options.onTokenRefreshed) onTokenRefreshed = options.onTokenRefreshed;
}

// [REFRESH TOKEN] Asks the backend for a new access token. The browser attaches
// the refresh cookie by itself. We use PLAIN axios here (not axiosClient) so a
// failing refresh can never trigger the interceptor below and loop forever.
//
// "Single flight": if 5 requests fail with 401 at the same moment, we send ONE
// refresh call and all 5 wait for it. This matters because of token rotation:
// the refresh token is single-use, so two parallel refresh calls would break.
let refreshPromise = null;
export function refreshAccessToken() {
  if (!refreshPromise) {
    refreshPromise = axios
      .post(`${baseURL}/auth/refresh`, null, { withCredentials: true })
      .then(function unwrap(response) {
        return response.data; // { token, user }
      })
      .finally(function done() {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

function toApiError(error) {
  const message =
    error.response?.data?.message || error.message || 'Something went wrong. Please try again.';
  return { message, status: error.response?.status };
}

// These endpoints must never trigger a refresh (wrong password also returns 401).
const NO_REFRESH_URLS = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout'];

axiosClient.interceptors.request.use(function attachToken(config) {
  const token = getToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

axiosClient.interceptors.response.use(
  function onSuccess(response) {
    return response;
  },
  async function onError(error) {
    const original = error.config;
    const status = error.response?.status;
    const skipRefresh = NO_REFRESH_URLS.some(function matches(url) {
      return original?.url?.includes(url);
    });

    // [REFRESH TOKEN] Access token expired -> refresh once -> replay the same request.
    // `_retry` makes sure we only try this once per request.
    if (status === 401 && original && !original._retry && !skipRefresh) {
      original._retry = true;

      let session;
      try {
        session = await refreshAccessToken();
      } catch {
        // Refresh token is also expired / revoked -> user really must log in again.
        onUnauthorized();
        return Promise.reject(toApiError(error));
      }

      onTokenRefreshed(session);
      original.headers.Authorization = `Bearer ${session.token}`;
      return axiosClient(original);
    }

    // The replayed request was rejected again -> the session is really gone.
    if (status === 401 && original?._retry) {
      onUnauthorized();
    }
    return Promise.reject(toApiError(error));
  }
);

export default axiosClient;
