"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api";

function isApiRequest(url: string): boolean {
  return url.startsWith(API_URL);
}

function bearerOf(headers: Headers): string | null {
  const v = headers.get("Authorization");
  return v && /^Bearer\s+/i.test(v) ? v.replace(/^Bearer\s+/i, "") : null;
}

/**
 * Nhiều trang nhận access token qua props (chụp lúc tải trang) nên phiên mở
 * lâu sẽ gửi token đã hết hạn. Vá window.fetch cho các lệnh gọi tới API:
 *  1. Trước khi gửi: lấy token mới nhất từ supabase (tự refresh khi sắp hết hạn).
 *  2. Gặp 401: refresh session một lần rồi gửi lại.
 *  3. Refresh thất bại: báo "Phiên đăng nhập đã hết hạn" rồi chuyển về đăng nhập.
 */
export function AuthFetchRefresher() {
  useEffect(() => {
    const originalFetch = window.fetch.bind(window);
    const supabase = createClient();
    let redirecting = false;

    const patched: typeof window.fetch = async (input, init) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      if (!isApiRequest(url)) return originalFetch(input, init);

      const request = new Request(input, init);
      const sent = bearerOf(request.headers);
      if (!sent) return originalFetch(input, init);

      const retryable = request.clone();

      let token = sent;
      try {
        const { data } = await supabase.auth.getSession();
        if (data.session?.access_token) token = data.session.access_token;
      } catch {
        /* dùng token hiện có */
      }
      if (token !== sent) request.headers.set("Authorization", `Bearer ${token}`);

      const res = await originalFetch(request);
      if (res.status !== 401) return res;

      try {
        const { data, error } = await supabase.auth.refreshSession();
        const fresh = data.session?.access_token;
        if (!error && fresh) {
          retryable.headers.set("Authorization", `Bearer ${fresh}`);
          return await originalFetch(retryable);
        }
      } catch {
        /* rơi xuống xử lý hết hạn */
      }

      if (!redirecting) {
        redirecting = true;
        toast.error("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
        const next = encodeURIComponent(
          window.location.pathname + window.location.search,
        );
        setTimeout(() => {
          window.location.href = `/login?next=${next}`;
        }, 1500);
      }
      return res;
    };

    window.fetch = patched;
    return () => {
      window.fetch = originalFetch;
    };
  }, []);

  return null;
}
