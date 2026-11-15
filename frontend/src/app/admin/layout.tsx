import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { dashboardPathForRoles, getCurrentProfile } from "@/lib/auth-api";
import { AdminLayout } from "@/components/admin/AdminLayout";

export default async function AdminRootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const headerStore = await headers();
  const pathname = headerStore.get("x-pathname") || "";
  const isLoginPage =
    pathname === "/admin" ||
    pathname === "/admin/" ||
    pathname.startsWith("/admin/login");

  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (session) {
    let nonAdminRedirect: string | null = null;
    try {
      const profile = await getCurrentProfile(session.access_token);
      if (profile.roles.includes("ADMIN")) {
        if (isLoginPage) {
          redirect("/admin/dashboard");
        }
        return <AdminLayout profile={profile}>{children}</AdminLayout>;
      }
      if (!isLoginPage) {
        nonAdminRedirect = dashboardPathForRoles(profile.roles);
      }
    } catch {
      // If error loading profile, fall back to plain container
    }
    if (nonAdminRedirect) {
      redirect(nonAdminRedirect);
    }
  }

  return <>{children}</>;
}
