import { atom } from 'recoil';

// [REFRESH TOKEN] Old versions stored the JWT under this key. We now keep the
// access token in memory only and remove the leftover from old logins.
const LEGACY_TOKEN_KEY = 'iep_auth_token';

/**
 * The short-lived ACCESS token, kept in memory only (never in localStorage).
 * If the page is reloaded it is lost, and App.jsx gets a new one from the
 * refresh cookie, which JavaScript cannot read, so XSS can't steal it.
 */
export const authTokenAtom = atom({
  key: 'authToken',
  default: null,
  effects: [
    function clearLegacyStorage() {
      localStorage.removeItem(LEGACY_TOKEN_KEY);
    },
  ],
});

/** The logged-in user's profile. Null when logged out or not yet fetched. */
export const currentUserAtom = atom({
  key: 'currentUser',
  default: null, // { id, name, email, role }
});

/** True while the app is checking whether a saved session is still valid. */
export const authLoadingAtom = atom({
  key: 'authLoading',
  default: true,
});
