import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { BackendHelloLogger } from "@/components/common/backend-hello-logger";
import { AuthFetchRefresher } from "@/components/common/auth-fetch-refresher";
import { Toaster } from "sonner";
import "./globals.css";

const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "SmartRecruit AI",
  description: "Nền tảng tuyển dụng và tìm việc thông minh với AI",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="vi"
      className={`${inter.variable} font-sans h-full antialiased`}
    >
      <body className="min-h-full flex flex-col font-sans">
        <BackendHelloLogger />
        <AuthFetchRefresher />
        {children}
        <Toaster position="top-right" richColors />
      </body>
    </html>
  );
}
