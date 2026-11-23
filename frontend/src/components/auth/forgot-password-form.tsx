"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Loader2, Mail, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createClient } from "@/lib/supabase/client";

const RESEND_COOLDOWN_SECONDS = 60;
const OTP_MIN_LENGTH = 6;
const OTP_MAX_LENGTH = 8;

function mapResetError(rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (
    lower.includes("error sending recovery email") ||
    lower.includes("unexpected_failure") ||
    lower.includes("smtp")
  ) {
    return "Không thể gửi email xác thực do máy chủ gửi mail (SMTP) trên Supabase đang gặp sự cố. Vui lòng kiểm tra lại cấu hình SMTP trong Supabase Dashboard.";
  }
  if (
    lower.includes("rate limit") ||
    lower.includes("for security purposes") ||
    lower.includes("too many requests")
  ) {
    return "Bạn gửi yêu cầu quá nhanh. Vui lòng đợi 60 giây rồi thử lại.";
  }
  if (lower.includes("invalid") || lower.includes("expired") || lower.includes("otp")) {
    return "Mã OTP không hợp lệ hoặc đã hết hạn. Vui lòng kiểm tra lại hoặc gửi mã mới.";
  }
  return rawMessage || "Đã xảy ra lỗi. Vui lòng thử lại sau.";
}

export function ForgotPasswordForm() {
  const [step, setStep] = React.useState<"request" | "verify">("request");
  const [email, setEmail] = React.useState("");
  const [otp, setOtp] = React.useState("");
  const [isLoading, setIsLoading] = React.useState(false);
  const [isResending, setIsResending] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const [errorMessage, setErrorMessage] = React.useState("");
  const [cooldown, setCooldown] = React.useState(0);

  React.useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((current) => Math.max(0, current - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const sendRecoveryEmail = async (targetEmail: string) => {
    const supabase = createClient();
    const redirectTo = `${window.location.origin}/auth/callback?next=/update-password`;
    const { error } = await supabase.auth.resetPasswordForEmail(targetEmail, {
      redirectTo,
    });
    if (error) {
      throw error;
    }
  };

  const handleRequestOtp = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setErrorMessage("Vui lòng nhập địa chỉ email.");
      return;
    }

    setIsLoading(true);
    setMessage("");
    setErrorMessage("");

    try {
      await sendRecoveryEmail(cleanEmail);
      setEmail(cleanEmail);
      setOtp("");
      setStep("verify");
      setCooldown(RESEND_COOLDOWN_SECONDS);
      setMessage(
        `Mã xác thực OTP đã được gửi tới ${cleanEmail}. Vui lòng kiểm tra hộp thư (kể cả mục Spam/Thư rác) và nhập mã bên dưới.`,
      );
    } catch (error) {
      const raw = error instanceof Error ? error.message : "";
      setErrorMessage(mapResetError(raw));
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyOtp = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage("");
    setMessage("");

    const cleanEmail = email.trim().toLowerCase();
    const cleanOtp = otp.trim();

    if (!new RegExp(`^\\d{${OTP_MIN_LENGTH},${OTP_MAX_LENGTH}}$`).test(cleanOtp)) {
      setErrorMessage("Mã OTP phải gồm từ 6 đến 8 chữ số.");
      return;
    }

    setIsLoading(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token: cleanOtp,
        type: "recovery",
      });

      if (error) throw error;
      if (!data.session) {
        throw new Error("Không thể tạo phiên xác thực từ mã OTP. Vui lòng thử lại.");
      }

      setMessage("Xác thực OTP thành công! Đang chuyển tới trang đặt mật khẩu mới...");
      window.location.href = "/update-password";
    } catch (error) {
      const raw = error instanceof Error ? error.message : "";
      setErrorMessage(mapResetError(raw));
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (cooldown > 0 || isResending) return;
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) return;

    setIsResending(true);
    setErrorMessage("");
    setMessage("");

    try {
      await sendRecoveryEmail(cleanEmail);
      setCooldown(RESEND_COOLDOWN_SECONDS);
      setMessage("Mã OTP mới đã được gửi. Vui lòng kiểm tra hộp thư của bạn.");
    } catch (error) {
      const raw = error instanceof Error ? error.message : "";
      setErrorMessage(mapResetError(raw));
    } finally {
      setIsResending(false);
    }
  };

  if (step === "verify") {
    return (
      <form onSubmit={handleVerifyOtp} className="space-y-5 font-sans">
        <div className="flex justify-center">
          <div className="rounded-full bg-[#EFF6FF] p-3.5 text-[#2563EB]">
            <Mail className="h-7 w-7" />
          </div>
        </div>

        <p className="text-center text-sm text-[#1F2937]/80">
          Nhập mã xác thực OTP đã được gửi đến{" "}
          <span className="font-semibold text-[#1F2937]">{email}</span>
        </p>

        <div className="space-y-2">
          <Label htmlFor="recovery-otp" className="text-[#1F2937]">
            Mã OTP xác thực
          </Label>
          <Input
            id="recovery-otp"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={OTP_MAX_LENGTH}
            value={otp}
            onChange={(event) =>
              setOtp(event.target.value.replace(/\D/g, "").slice(0, OTP_MAX_LENGTH))
            }
            placeholder="000000"
            className="text-center text-2xl font-semibold tracking-[0.35em] text-[#1F2937]"
            disabled={isLoading}
            autoFocus
          />
          <p className="text-xs text-muted-foreground">
            Bạn cũng có thể bấm trực tiếp vào liên kết đặt lại mật khẩu trong email nếu có.
          </p>
        </div>

        {message && (
          <div className="flex items-start gap-2 rounded-lg bg-[#EFF6FF] p-3 text-sm text-[#2563EB]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{message}</span>
          </div>
        )}

        {errorMessage && (
          <p className="rounded-lg bg-red-50 p-3 text-sm text-destructive">
            {errorMessage}
          </p>
        )}

        <Button
          type="submit"
          className="w-full bg-[#2563EB] text-white hover:bg-[#3B82F6]"
          disabled={isLoading || otp.length < OTP_MIN_LENGTH}
        >
          {isLoading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ShieldCheck className="h-4 w-4" />
          )}
          Xác thực OTP &amp; Đặt mật khẩu mới
        </Button>

        <div className="flex items-center justify-between gap-2 pt-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-[#1F2937]"
            onClick={() => {
              setStep("request");
              setOtp("");
              setMessage("");
              setErrorMessage("");
            }}
            disabled={isLoading}
          >
            <ArrowLeft className="h-4 w-4" />
            Đổi email
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-[#2563EB] hover:bg-[#EFF6FF] hover:text-[#2563EB]"
            onClick={handleResendOtp}
            disabled={cooldown > 0 || isResending || isLoading}
          >
            {isResending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {cooldown > 0 ? `Gửi lại sau ${cooldown}s` : "Gửi lại mã OTP"}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={handleRequestOtp} className="space-y-5 font-sans">
      <div className="space-y-2">
        <Label htmlFor="email" className="text-[#1F2937]">
          Email tài khoản
        </Label>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          placeholder="name@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
          disabled={isLoading}
        />
      </div>

      {errorMessage && (
        <p className="rounded-lg bg-red-50 p-3 text-sm text-destructive">
          {errorMessage}
        </p>
      )}

      <Button
        type="submit"
        className="w-full bg-[#2563EB] text-white hover:bg-[#3B82F6]"
        disabled={isLoading}
      >
        {isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
        Gửi mã xác thực OTP
      </Button>

      <Button variant="ghost" className="w-full" asChild>
        <Link href="/login">Quay lại đăng nhập</Link>
      </Button>
    </form>
  );
}
