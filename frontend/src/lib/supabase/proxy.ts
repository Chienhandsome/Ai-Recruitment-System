import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabasePublicConfig } from "./config";

const protectedPrefixes = [
  "/candidate/applications",
  "/candidate/invitations",
  "/candidate/profile",
  "/candidate/saved-jobs",
  "/candidate/billing",
  "/candidate/verification",
  "/recruiter",
  "/admin",
];

/**
 * Public routes where we should NOT attempt to refresh the session.
 * This prevents "Refresh Token Not Found" errors when stale cookies exist
 * during signup/login flows.
 */
const publicAuthPrefixes = [
  "/login",
  "/register",
  "/signup",
  "/verify-email",
  "/auth/callback",
  "/auth/confirm",
  "/forgot-password",
  "/reset-password",
  "/update-password",
  "/complete-registration",
  "/api/auth",
];

// Middleware runs on Edge — use console directly
const isDev = process.env.NODE_ENV === "development";

function logDebug(message: string) {
  if (isDev) console.log(`[middleware] ${message}`);
}

function logWarn(message: string) {
  console.warn(`[middleware] ${message}`);
}

function isPublicAuthRoute(pathname: string): boolean {
  if (
    pathname === "/admin" ||
    pathname === "/admin/" ||
    pathname === "/admin/login" ||
    pathname.startsWith("/admin/login/")
  ) {
    return true;
  }
  return publicAuthPrefixes.some((prefix) => pathname.startsWith(prefix));
}

function isProtectedPath(pathname: string): boolean {
  if (
    pathname === "/admin" ||
    pathname === "/admin/" ||
    pathname === "/admin/login" ||
    pathname.startsWith("/admin/login/")
  ) {
    return false;
  }
  return protectedPrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`),
  );
}

export async function updateSession(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  logDebug(`→ ${request.method} ${pathname}`);

  const config = getSupabasePublicConfig();
  if (!config.url || !config.publishableKey) {
    logWarn("Supabase not configured — skipping auth check");
    return NextResponse.next({ request });
  }

  // Skip session refresh for public auth routes to avoid
  // "Invalid Refresh Token" errors from stale cookies during signup/login.
  if (isPublicAuthRoute(pathname)) {
    logDebug(`Public auth route ${pathname} — skipping session refresh`);
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-pathname", pathname);
    return NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    });
  }

  // Fast-path: If visiting a non-protected route, pass through immediately without blocking on remote auth calls
  const isProtectedRoute = isProtectedPath(pathname);
  if (!isProtectedRoute) {
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-pathname", pathname);
    return NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    });
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-pathname", pathname);
  let response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
  const supabase = createServerClient(config.url, config.publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  let data: any = null;
  let error: any = null;
  try {
    const claimsPromise = supabase.auth.getClaims();
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Supabase auth timeout")), 6000)
    );
    const res: any = await Promise.race([claimsPromise, timeoutPromise]);
    data = res.data;
    error = res.error;
  } catch (err: any) {
    logWarn(`Supabase auth check timed out or failed: ${err.message}`);
    // Fallback: If not a protected route, let the user load the page immediately
    if (!isProtectedRoute) {
      return NextResponse.next({ request });
    }
  }

  // If refresh token is invalid/not found, clear the stale session cookies
  // and let the request proceed (user will be treated as unauthenticated).
  if (error && "code" in error && error.code === "refresh_token_not_found") {
    logWarn(`Stale refresh token detected — clearing session cookies`);
    const clearResponse = NextResponse.next({ request });
    request.cookies.getAll().forEach(({ name }) => {
      if (name.startsWith("sb-")) {
        clearResponse.cookies.delete(name);
      }
    });
    const requiresAuthentication = isProtectedPath(pathname);
    if (requiresAuthentication) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = pathname.startsWith("/admin") ? "/admin" : "/login";
      loginUrl.searchParams.set("next", pathname);
      return NextResponse.redirect(loginUrl);
    }
    return clearResponse;
  }

  const claims = data?.claims;

  const requiresAuthentication = isProtectedPath(pathname);

  if (requiresAuthentication && !claims) {
    const targetLogin = pathname.startsWith("/admin") ? "/admin" : "/login";
    logWarn(`Protected route ${pathname} — no valid session, redirecting to ${targetLogin}`);
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = targetLogin;
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (requiresAuthentication && claims) {
    const sub = (claims as Record<string, unknown>).sub;
    logDebug(`Protected route ${pathname} — authenticated (sub=${sub})`);
  }

  return response;
}
