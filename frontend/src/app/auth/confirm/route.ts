import { type EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import {
  bootstrapProfile,
  dashboardPathForRoles,
} from "@/lib/auth-api";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { requireSupabasePublicConfig } from "@/lib/supabase/config";
import type { PublicSignupRole } from "@/types/auth";

export const dynamic = "force-dynamic";

const supportedTypes = new Set<EmailOtpType>([
  "signup",
  "invite",
  "recovery",
  "email_change",
  "email",
]);

function parseType(value: string | null): EmailOtpType | null {
  return value && supportedTypes.has(value as EmailOtpType)
    ? (value as EmailOtpType)
    : null;
}

type PendingCookie = {
  name: string;
  value: string;
  options: CookieOptions;
};

export async function GET(request: NextRequest) {
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const type = parseType(request.nextUrl.searchParams.get("type"));

  if (!tokenHash || !type) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("error", "Liên kết xác thực không hợp lệ hoặc đã hết hạn.");
    return NextResponse.redirect(loginUrl);
  }

  const pendingCookies: PendingCookie[] = [];
  const pendingHeaders: Record<string, string> = {};

  const redirectWithAuthState = (destination: URL) => {
    const response = NextResponse.redirect(destination);

    pendingCookies.forEach(({ name, value, options }) => {
      response.cookies.set(name, value, options);
    });
    Object.entries(pendingHeaders).forEach(([name, value]) => {
      response.headers.set(name, value);
    });

    return response;
  };

  try {
    const { url, publishableKey } = requireSupabasePublicConfig();
    const supabase = createServerClient(url, publishableKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headersToSet) {
          pendingCookies.push(...cookiesToSet);
          Object.assign(pendingHeaders, headersToSet);
        },
      },
    });

    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type,
    });

    if (error) throw error;
    if (!data.session) {
      throw new Error("Không thể tạo phiên đăng nhập từ liên kết xác thực.");
    }

    if (type === "recovery") {
      return redirectWithAuthState(new URL("/update-password", request.url));
    }

    const intentRole = (data.user?.user_metadata?.signup_intent as PublicSignupRole) || undefined;
    const profile = await bootstrapProfile(data.session.access_token, intentRole);
    return redirectWithAuthState(
      new URL(dashboardPathForRoles(profile.roles), request.url),
    );
  } catch (error) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set(
      "error",
      error instanceof Error
        ? error.message
        : "Không thể xác thực liên kết.",
    );
    return redirectWithAuthState(loginUrl);
  }
}
