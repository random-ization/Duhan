import React from 'react';
import { Navigate, Outlet, useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';
import { Loading } from './common/Loading';
import { ensureLocaleNamespaces } from '../utils/i18nNamespaceLoader';
import { DEFAULT_LANGUAGE, isValidLanguage } from './LanguageRouter';
import { localizeInternalPath } from '../utils/localizedRouting';
// Authed-app utilities (see src/styles/app.css). This component is lazy and
// wraps every authenticated route, so the CSS stays out of the public
// first-screen bundle while still covering onboarding/admin, which render
// outside AppLayout.
import '../styles/app.css';

// NOTE: We used to call `useConvexAuth()` directly here. That pulled
// `convex/react` into the entry chunk because `routes.tsx` imports
// `ProtectedRoute` statically. We now derive the same signals from
// `useAuth()`:
//   - `loading`  = Convex session loading OR viewer doc loading
//   - `user`     = the resolved viewer (or null if signed out / stale)
// The Convex-backed `useAuth()` value is only provided once a user
// actually navigates to an authed route (via the lazy
// `AuthedAppProviders` chunk); on public routes `PublicAuthProvider`
// supplies `{ loading: false, user: null }` so this component simply
// redirects to /auth without any Convex code being loaded.

interface ProtectedRouteProps {
  requireAdmin?: boolean;
  redirectTo?: string;
}

export function buildProtectedAuthRedirectTarget(
  lang: string | undefined,
  pathname: string,
  search: string,
  hash: string
): string {
  const nextLang = lang && isValidLanguage(lang) ? lang : DEFAULT_LANGUAGE;
  const destination = `${pathname}${search}${hash}`;
  return `/${nextLang}/auth?redirect=${encodeURIComponent(destination)}`;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  requireAdmin = false,
  redirectTo,
}) => {
  const location = useLocation();
  const { lang } = useParams<{ lang: string }>();
  const { t } = useTranslation();
  const { user, loading, language } = useAuth();
  // Once `loading` has settled, a truthy `user` means the Convex session
  // resolved to a valid viewer. On public pages `PublicAuthProvider` always
  // reports `user === null`, so we fall through to the redirect below.
  const isAuthenticated = !loading && user !== null;
  useQuery({
    queryKey: ['i18n', 'namespace', 'protected', language],
    queryFn: () => ensureLocaleNamespaces(language, ['public', 'app']),
    enabled: isAuthenticated && Boolean(language),
    staleTime: Infinity,
    gcTime: Infinity,
  });
  // Monitor session expiration - removed modal logic
  // useEffect(() => {
  //   if (sessionExpired && !isLoading && !userDataLoading) {
  //     // Logic to show modal removed
  //   }
  // }, [sessionExpired, isLoading, userDataLoading]);

  // Step 1: ANY loading state = show loading, DO NOT redirect
  // This is CRITICAL to avoid the race condition. `loading` is already
  // the AuthContext-combined flag: session loading OR viewer-doc loading.
  if (loading) {
    return (
      <Loading fullScreen size="lg" text={t('common.loading', { defaultValue: 'Loading...' })} />
    );
  }

  // Step 2: Only after ALL loading is complete, check authentication
  // At this point isAuthenticated has its final value
  if (!isAuthenticated) {
    const nextTarget =
      redirectTo ||
      buildProtectedAuthRedirectTarget(lang, location.pathname, location.search, location.hash);
    return <Navigate to={nextTarget} replace />;
  }

  // Step 3: Authenticated but no user record available (stale/broken session edge case)
  // AuthContext attempts repair by signing out; redirect as final fallback.
  if (!user) {
    const nextTarget =
      redirectTo ||
      buildProtectedAuthRedirectTarget(lang, location.pathname, location.search, location.hash);
    return <Navigate to={nextTarget} replace />;
  }

  // Step 4: Admin role check
  if (requireAdmin && user.role !== 'ADMIN') {
    const nextTarget = redirectTo || localizeInternalPath('/dashboard', lang || DEFAULT_LANGUAGE);
    return <Navigate to={nextTarget} replace />;
  }

  // Step 5: All checks passed
  return <Outlet />;
};
