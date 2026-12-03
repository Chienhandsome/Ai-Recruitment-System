import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const { email, password, fullName, role } = await request.json();

    if (!email || !password || !fullName || !role) {
      return NextResponse.json(
        { message: "Vui lòng điền đầy đủ thông tin bắt buộc." },
        { status: 400 },
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const secretKey = process.env.SUPABASE_SECRET_KEY;

    if (!supabaseUrl || !secretKey) {
      console.error(
        "Register: NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY is not configured.",
      );
      return NextResponse.json(
        { message: "Chức năng đăng ký tạm thời chưa sẵn sàng. Vui lòng thử lại sau." },
        { status: 503 },
      );
    }

    const admin = createClient(supabaseUrl, secretKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    const cleanEmail = String(email).trim().toLowerCase();

    const { data, error } = await admin.auth.admin.createUser({
      email: cleanEmail,
      password: String(password),
      email_confirm: true,
      user_metadata: {
        full_name: String(fullName).trim(),
        signup_intent: role,
      },
    });

    if (error) {
      const msg = error.message?.toLowerCase() || "";
      if (
        msg.includes("already registered") ||
        msg.includes("already been registered") ||
        msg.includes("user already exists")
      ) {
        return NextResponse.json(
          { message: "Email này đã được đăng ký. Vui lòng đăng nhập." },
          { status: 409 },
        );
      }
      return NextResponse.json(
        { message: error.message || "Không thể tạo tài khoản." },
        { status: 400 },
      );
    }

    return NextResponse.json({
      success: true,
      user: data.user,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Đã có lỗi xảy ra.";
    return NextResponse.json({ message }, { status: 500 });
  }
}
