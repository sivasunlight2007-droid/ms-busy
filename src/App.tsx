import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CallProvider } from './context/CallContext';

const AuthPage = lazy(() => import('./pages/AuthPage').then((m) => ({ default: m.AuthPage })));
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const ProfilePage = lazy(() => import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage })));
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const CallOverlay = lazy(() =>
  import('./components/calls/CallOverlay').then((m) => ({ default: m.CallOverlay }))
);

function FullscreenLoader() {
  return (
    <div className="min-h-screen bg-[#09090E] text-[#F4F4F7] flex items-center justify-center">
      <Loader2 className="w-6 h-6 animate-spin text-violet-400" />
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { firebaseUser, isAuthReady } = useAuth();

  if (!isAuthReady) {
    return <FullscreenLoader />;
  }

  if (!firebaseUser || !firebaseUser.emailVerified) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}

function PublicAuthRoute() {
  const { firebaseUser, isAuthReady } = useAuth();

  if (!isAuthReady) {
    return <FullscreenLoader />;
  }

  if (firebaseUser && firebaseUser.emailVerified) {
    return <Navigate to="/" replace />;
  }

  return <AuthPage />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <CallProvider>
            <Suspense fallback={<FullscreenLoader />}>
              <Routes>
                <Route path="/login" element={<PublicAuthRoute />} />
                <Route path="/register" element={<PublicAuthRoute />} />
                <Route
                  path="/"
                  element={
                    <ProtectedRoute>
                      <DashboardPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/chats/:chatId"
                  element={
                    <ProtectedRoute>
                      <DashboardPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/profile"
                  element={
                    <ProtectedRoute>
                      <ProfilePage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/settings"
                  element={
                    <ProtectedRoute>
                      <SettingsPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
              <CallOverlay />
            </Suspense>
          </CallProvider>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
