import Link from "next/link";
import { ArrowLeft, Search, SearchX } from "lucide-react";
import { PublicHeader } from "@/components/layout/public-header";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <PublicHeader />
      <main className="flex flex-1 items-center justify-center px-4 py-16">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-xs">
          <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-blue-50 text-[#2563EB]">
            <SearchX className="size-7" />
          </div>
          <p className="mt-5 text-xs font-bold uppercase tracking-wider text-[#2563EB]">Lỗi 404</p>
          <h1 className="mt-1 text-2xl font-extrabold text-[#1F2937]">Không tìm thấy trang</h1>
          <p className="mt-2 text-sm text-slate-600">
            Đường dẫn có thể đã thay đổi hoặc không còn tồn tại. Hãy quay lại trang chủ hoặc tìm việc làm phù hợp.
          </p>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Link
              href="/"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="size-4" />
              Về trang chủ
            </Link>
            <Link
              href="/candidate"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#2563EB] px-4 py-2 text-sm font-bold text-white hover:bg-blue-700"
            >
              <Search className="size-4" />
              Tìm việc làm
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
