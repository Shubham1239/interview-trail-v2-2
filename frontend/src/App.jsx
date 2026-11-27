import { useEffect } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { useRecoilCallback, useSetRecoilState } from 'recoil';
import { authTokenAtom, currentUserAtom, authLoadingAtom } from './atoms/auth';
import { configureAxiosClient } from './api/axios';
import { refreshSession } from './api/auth';
import { ROLES } from './roles';

import Navbar from './components/Navbar';
import Footer from './components/Footer';
import ErrorBoundary from './components/ErrorBoundary';
import ProtectedRoute from './components/ProtectedRoute';
import ToastViewport from './components/ui/Toast';

import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import FeedPage from './pages/FeedPage';
import PostPage from './pages/PostPage';
import PostFormPage from './pages/PostFormPage';
import DashboardPage from './pages/DashboardPage';

export default function App() {
  const setLoading = useSetRecoilState(authLoadingAtom);

  // api/axios.js is a plain file, not a component — it can't read Recoil
  // state itself. These two give it a way to: read the current token, and
  // clear the session if a request comes back 401.
  const getToken = useRecoilCallback(function makeGetToken({ snapshot }) {
    return function getToken() {
      return snapshot.getLoadable(authTokenAtom).getValue();
    };
  }, []);

  const clearSession = useRecoilCallback(function makeClearSession({ reset }) {
    return function clearSession() {
      reset(authTokenAtom);
      reset(currentUserAtom);
    };
  }, []);

  // [REFRESH TOKEN] Stores the new access token (and user) that came back from /auth/refresh.
  const applyRefreshedSession = useRecoilCallback(function makeApplySession({ set }) {
    return function applySession(session) {
      set(authTokenAtom, session.token);
      if (session.user) set(currentUserAtom, session.user);
    };
  }, []);

  useEffect(
    function wireAxios() {
      configureAxiosClient({
        getToken: getToken,
        onUnauthorized: clearSession,
        onTokenRefreshed: applyRefreshedSession,
      });
    },
    [getToken, clearSession, applyRefreshedSession]
  );

  // [REFRESH TOKEN] On every page load the access token is gone (memory only), so
  // ask the backend for a new one using the refresh cookie. If the cookie is
  // valid the user stays logged in; if not, they are simply logged out.
  useEffect(
    function restoreSession() {
      refreshSession()
        .then(applyRefreshedSession)
        .catch(function handleFailure() {
          clearSession();
        })
        .finally(function stopLoading() {
          setLoading(false);
        });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  return (
    <BrowserRouter>
      <ErrorBoundary>
        <div className="flex min-h-screen flex-col">
          <Navbar />
          <main className="flex-1">
            <Routes>
              <Route path="/" element={<FeedPage />} />
              <Route path="/posts/:postId" element={<PostPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />

              <Route element={<ProtectedRoute />}>
                <Route path="/posts/new" element={<PostFormPage />} />
                <Route path="/posts/:postId/edit" element={<PostFormPage />} />
              </Route>

              <Route element={<ProtectedRoute minRole={ROLES.MODERATOR} />}>
                <Route path="/dashboard" element={<DashboardPage />} />
              </Route>

              <Route path="*" element={<p className="py-16 text-center">Page not found.</p>} />
            </Routes>
          </main>
          <Footer />
        </div>
        <ToastViewport />
      </ErrorBoundary>
    </BrowserRouter>
  );
}
