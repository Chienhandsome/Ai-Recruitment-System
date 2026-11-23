import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireSupabasePublicConfig } from "@/lib/supabase/config";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const { email } = await request.json();

    if (!email) {
      return NextResponse.json(
        { message: "Vui lòng nhập địa chỉ email." },
        { status: 400 },
      );
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const { url, publishableKey } = requireSupabasePublicConfig();

    const supabase = createClient(url, publishableKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    const origin =
      request.headers.get("origin") ||
      process.env.NEXT_PUBLIC_SITE_URL ||
      "http://localhost:3000";

    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: `${origin}/auth/callback?next=/update-password`,
    });

    if (error) {
      return NextResponse.json(
        {
          message:
            error.message ||
            "Không thể gửi email đặt lại mật khẩu. Vui lòng kiểm tra cấu hình SMTP.",
        },
        { status: 400 },
      );
    }

    return NextResponse.json({
      success: true,
      message:
        "Mã xác thực OTP đặt lại mật khẩu đã được gửi tới email của bạn. Vui lòng kiểm tra hộp thư.",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Đã có lỗi xảy ra.";
    return NextResponse.json({ message }, { status: 500 });
  }
}
