"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  updatePasswordSchema,
  type UpdatePasswordValues,
} from "@/schemas/auth.schema";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";

export function UpdatePasswordForm() {
  const router = useRouter();
  const [isCheckingSession, setIsCheckingSession] = React.useState(true);
  const [hasValidSession, setHasValidSession] = React.useState(false);
  const [isLoading, setIsLoading] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState("");

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<UpdatePasswordValues>({
    resolver: zodResolver(updatePasswordSchema),
    defaultValues: {
      password: "",
      confirmPassword: "",
    },
  });

  React.useEffect(() => {
    const supabase = createClient();
    let mounted = true;

    const verifySession = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (mounted) {
          setHasValidSession(Boolean(session));
        }
      } finally {
        if (mounted) {
          setIsCheckingSession(false);
        }
      }
    };

    verifySession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event: AuthChangeEvent, session: Session | null) => {
      if (!mounted) return;
      if (
        event === "PASSWORD_RECOVERY" ||
        event === "SIGNED_IN" ||
        event === "TOKEN_REFRESHED"
      ) {
        setHasValidSession(Boolean(session));
        setIsCheckingSession(false);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const onSubmit = async (values: UpdatePasswordValues) => {
    setIsLoading(true);
    setErrorMessage("");

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.updateUser({
        password: values.password,
      });
      if (error) throw error;

      await supabase.auth.signOut();
      router.replace("/login");
      router.refresh();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Không thể cập nhật mật khẩu.",
      );
    } finally {
      setIsLoading(false);
    }
  };

  if (isCheckingSession) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-8 text-sm text-muted-foreground font-sans">
        <Loader2 className="h-6 w-6 animate-spin text-[#2563EB]" />
        <span>Đang kiểm tra phiên xác thực...</span>
      </div>
    );
  }

  if (!hasValidSession) {
    return (
      <div className="space-y-5 font-sans">
        <div className="flex items-start gap-3 rounded-lg bg-red-50 p-4 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="space-y-1">
            <p className="font-semibold">Phiên xác thực không hợp lệ hoặc đã hết hạn</p>
            <p className="text-destructive/90">
              Bạn cần xác thực mã OTP được gửi qua email trước khi đặt lại mật khẩu mới.
            </p>
          </div>
        </div>

        <Button
          asChild
          className="w-full bg-[#2563EB] text-white hover:bg-[#3B82F6]"
        >
          <Link href="/forgot-password">Yêu cầu mã OTP mới</Link>
        </Button>

        <Button variant="ghost" className="w-full" asChild>
          <Link href="/login">Quay lại đăng nhập</Link>
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-5 font-sans">
      <div className="space-y-2">
        <Label htmlFor="password" className="text-[#1F2937]">
          Mật khẩu mới
        </Label>
        <Input
          id="password"
          type="password"
          autoComplete="new-password"
          {...register("password")}
          disabled={isLoading}
        />
        {errors.password && (
          <p className="text-sm text-destructive">{errors.password.message}</p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="confirmPassword" className="text-[#1F2937]">
          Xác nhận mật khẩu mới
        </Label>
        <Input
          id="confirmPassword"
          type="password"
          autoComplete="new-password"
          {...register("confirmPassword")}
          disabled={isLoading}
        />
        {errors.confirmPassword && (
          <p className="text-sm text-destructive">
            {errors.confirmPassword.message}
          </p>
        )}
      </div>

      {errorMessage && (
        <p className="rounded-md bg-red-50 p-3 text-sm text-destructive">
          {errorMessage}
        </p>
      )}

      <Button
        type="submit"
        className="w-full bg-[#2563EB] text-white hover:bg-[#3B82F6]"
        disabled={isLoading}
      >
        {isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
        Cập nhật mật khẩu
      </Button>
    </form>
  );
}
