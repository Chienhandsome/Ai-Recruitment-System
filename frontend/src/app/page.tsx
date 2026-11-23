import Link from "next/link";
import {
  Search,
  MapPin,
  Briefcase,
  Code,
  Megaphone,
  Users,
  Calculator,
  Palette,
  ArrowRight,
  Sparkles,
  Building2,
  TrendingUp,
  Clock,
  ShieldCheck,
  Flame,
  CheckCircle2,
  WalletCards,
  ArrowUpRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { SectionHeading } from "@/components/common/section-heading";
import { PublicHeader } from "@/components/layout/public-header";
import { PublicFooter } from "@/components/layout/public-footer";
import {
  getCandidateJobCategories,
  getCandidateJobs,
  type CandidateJobSummary,
} from "@/lib/candidate-api";
import { formatSalary, formatJobDate, workingModelLabels, employmentTypeLabels } from "@/lib/job-display";
import { CompanyLogo } from "@/components/candidate/company-logo";

const TRENDING_KEYWORDS = [
  "ReactJS",
  "Node.js",
  "AI Engineer",
  "Golang",
  "Product Manager",
  "Thực tập sinh",
  "Remote",
  "Frontend",
];

const TOP_EMPLOYERS = [
  {
    name: "Công ty Cổ phần Công nghệ SmartTech",
    industry: "Công nghệ thông tin & AI",
    openRoles: "8 vị trí",
    logoUrl: null,
    isVerified: true,
  },
  {
    name: "VNG Corporation",
    industry: "Internet & Digital Entertainment",
    openRoles: "14 vị trí",
    logoUrl: null,
    isVerified: true,
  },
  {
    name: "FPT Software",
    industry: "Dịch vụ CNTT Toàn cầu",
    openRoles: "26 vị trí",
    logoUrl: null,
    isVerified: true,
  },
  {
    name: "Techcombank Digital",
    industry: "Ngân hàng & Fintech",
    openRoles: "11 vị trí",
    logoUrl: null,
    isVerified: true,
  },
  {
    name: "Shopee Vietnam",
    industry: "Thương mại điện tử",
    openRoles: "19 vị trí",
    logoUrl: null,
    isVerified: true,
  },
  {
    name: "Viettel Telecom",
    industry: "Viễn thông & Dữ liệu số",
    openRoles: "15 vị trí",
    logoUrl: null,
    isVerified: true,
  },
];

export default async function HomePage() {
  const [categoriesRes, latestJobsRes, hotJobsRes] = await Promise.all([
    getCandidateJobCategories().catch(() => []),
    getCandidateJobs(null, { limit: 8, sort: "newest" }).catch(() => ({
      data: [] as CandidateJobSummary[],
      meta: { total: 0, page: 1, limit: 8, totalPages: 0 },
    })),
    getCandidateJobs(null, { limit: 6, minSalary: 20000000, sort: "salary_desc" }).catch(() => ({
      data: [] as CandidateJobSummary[],
      meta: { total: 0, page: 1, limit: 6, totalPages: 0 },
    })),
  ]);

  const categories = categoriesRes;
  const latestJobs = latestJobsRes.data ?? [];
  const hotJobs = hotJobsRes.data ?? [];

  const getDepartmentIcon = (name: string) => {
    switch (name) {
      case "Công nghệ thông tin":
        return <Code className="h-6 w-6 text-[#2563EB]" />;
      case "Kinh doanh":
        return <Briefcase className="h-6 w-6 text-[#2563EB]" />;
      case "Marketing":
        return <Megaphone className="h-6 w-6 text-[#2563EB]" />;
      case "Nhân sự":
        return <Users className="h-6 w-6 text-[#2563EB]" />;
      case "Kế toán":
        return <Calculator className="h-6 w-6 text-[#2563EB]" />;
      case "Thiết kế":
        return <Palette className="h-6 w-6 text-[#2563EB]" />;
      default:
        return <Briefcase className="h-6 w-6 text-[#2563EB]" />;
    }
  };

  return (
    <div className="flex flex-col min-h-screen font-sans bg-slate-50/50">
      <PublicHeader />

      <main className="flex-1">
        {/* Hero Section */}
        <section className="relative bg-gradient-to-b from-[#EFF6FF] via-blue-50/40 to-white py-16 lg:py-24 overflow-hidden border-b border-slate-200/80">
          <div className="container mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
            <div className="max-w-4xl mx-auto text-center">
              <div className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-white/80 px-4 py-1.5 text-xs font-semibold text-[#2563EB] shadow-sm backdrop-blur-sm mb-6">
                <Sparkles className="size-4 text-[#3B82F6]" />
                <span>Nền tảng tuyển dụng thông minh ứng dụng Trí tuệ Nhân tạo</span>
              </div>

              <h1 className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-extrabold tracking-tight text-[#1F2937] mb-6 leading-tight">
                Tìm kiếm công việc mơ ước cùng <span className="text-[#2563EB]">AI</span>
              </h1>
              <p className="text-base sm:text-lg md:text-xl text-slate-600 mb-8 max-w-2xl mx-auto font-normal">
                Khám phá hàng ngàn cơ hội việc làm chất lượng cao từ các doanh nghiệp hàng đầu. AI phân tích CV giúp bạn tìm vị trí phù hợp với mức lương tốt nhất.
              </p>

              {/* Job Search Form */}
              <form
                action="/candidate"
                method="GET"
                className="bg-white p-3 sm:p-4 rounded-2xl shadow-xl shadow-blue-900/5 border border-slate-200/80 flex flex-col md:flex-row gap-3 sm:gap-4 max-w-3xl mx-auto text-left"
              >
                <div className="relative flex-1">
                  <Search className="absolute left-3.5 top-3.5 h-5 w-5 text-slate-400" />
                  <Input
                    name="search"
                    placeholder="Chức danh, kỹ năng, tên công ty..."
                    className="pl-11 h-12 text-sm sm:text-base border-0 focus-visible:ring-1 focus-visible:ring-[#2563EB] bg-slate-50 rounded-xl text-[#1F2937]"
                  />
                </div>
                <div className="hidden md:block w-px bg-slate-200 my-2"></div>
                <div className="relative flex-1">
                  <MapPin className="absolute left-3.5 top-3.5 h-5 w-5 text-slate-400" />
                  <Input
                    name="location"
                    placeholder="Tất cả địa điểm (Hà Nội, TP.HCM...)"
                    className="pl-11 h-12 text-sm sm:text-base border-0 focus-visible:ring-1 focus-visible:ring-[#2563EB] bg-slate-50 rounded-xl text-[#1F2937]"
                  />
                </div>
                <Button
                  type="submit"
                  className="h-12 px-8 text-base font-bold shrink-0 w-full md:w-auto rounded-xl bg-[#2563EB] hover:bg-[#1d4ed8] text-white shadow-md shadow-blue-500/20"
                >
                  Tìm việc ngay
                </Button>
              </form>

              {/* Trending search tags */}
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-xs">
                <span className="text-slate-500 font-medium">Xu hướng tìm kiếm:</span>
                {TRENDING_KEYWORDS.map((kw) => (
                  <Link
                    key={kw}
                    href={`/candidate?search=${encodeURIComponent(kw)}`}
                    className="rounded-full border border-slate-200 bg-white/90 px-3 py-1 font-medium text-slate-700 hover:border-blue-300 hover:bg-[#EFF6FF] hover:text-[#2563EB] transition"
                  >
                    {kw}
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Trust & Social Proof Strip */}
        <section className="border-b border-slate-200 bg-white py-6">
          <div className="container mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4 md:gap-8 text-center">
              <div className="flex flex-col items-center justify-center p-2">
                <div className="flex items-center gap-2 text-2xl sm:text-3xl font-extrabold text-[#2563EB]">
                  <Briefcase className="size-6 text-[#3B82F6]" />
                  <span>2.500+</span>
                </div>
                <p className="mt-1 text-xs sm:text-sm font-medium text-slate-600">Việc làm đang tuyển dụng</p>
              </div>

              <div className="flex flex-col items-center justify-center p-2">
                <div className="flex items-center gap-2 text-2xl sm:text-3xl font-extrabold text-[#2563EB]">
                  <Building2 className="size-6 text-[#3B82F6]" />
                  <span>450+</span>
                </div>
                <p className="mt-1 text-xs sm:text-sm font-medium text-slate-600">Doanh nghiệp đã xác thực</p>
              </div>

              <div className="flex flex-col items-center justify-center p-2">
                <div className="flex items-center gap-2 text-2xl sm:text-3xl font-extrabold text-[#2563EB]">
                  <Clock className="size-6 text-[#3B82F6]" />
                  <span>98.2%</span>
                </div>
                <p className="mt-1 text-xs sm:text-sm font-medium text-slate-600">Phản hồi hồ sơ trong 48h</p>
              </div>

              <div className="flex flex-col items-center justify-center p-2">
                <div className="flex items-center gap-2 text-2xl sm:text-3xl font-extrabold text-[#2563EB]">
                  <ShieldCheck className="size-6 text-[#3B82F6]" />
                  <span>4.9 / 5</span>
                </div>
                <p className="mt-1 text-xs sm:text-sm font-medium text-slate-600">Mức độ hài lòng ứng viên</p>
              </div>
            </div>
          </div>
        </section>

        {/* Latest Jobs Section */}
        <section className="py-14 sm:py-20 bg-slate-50/60">
          <div className="container mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-8 gap-4">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#2563EB]">
                  <Sparkles className="size-4" />
                  Cơ hội mới cập nhật
                </div>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-[#1F2937] mt-1">
                  Việc làm mới nhất hôm nay
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Các vị trí tuyển dụng vừa được các doanh nghiệp đăng tải trong 24 giờ qua
                </p>
              </div>
              <Link
                href="/candidate?sort=newest"
                className="inline-flex items-center gap-1.5 text-sm font-bold text-[#2563EB] hover:text-[#1d4ed8] group shrink-0"
              >
                Xem tất cả việc làm
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
              </Link>
            </div>

            {latestJobs.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
                {latestJobs.map((job) => (
                  <article
                    key={job.id}
                    className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all duration-200 hover:-translate-y-1 hover:border-blue-200 hover:shadow-lg"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <CompanyLogo
                          name={job.company?.name || "Doanh nghiệp"}
                          logoUrl={job.company?.logoUrl}
                          className="size-11 rounded-xl border-slate-200 bg-slate-50 shrink-0"
                        />
                        <div className="flex flex-col items-end gap-1">
                          {job.company?.isVerified && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200">
                              <ShieldCheck className="size-3" />
                              Xác thực
                            </span>
                          )}
                          {job.isHot && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 border border-amber-200">
                              <Flame className="size-3 text-amber-600" />
                              Tuyển gấp
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-3.5">
                        <p className="text-xs font-medium text-slate-500 truncate">
                          {job.company?.name || "Doanh nghiệp ẩn danh"}
                        </p>
                        <Link
                          href={`/candidate/jobs/${job.id}`}
                          className="mt-1 line-clamp-2 block text-base font-bold text-[#1F2937] group-hover:text-[#2563EB] transition"
                        >
                          {job.title}
                        </Link>
                      </div>

                      <div className="mt-3 space-y-1.5 text-xs text-slate-600">
                        <div className="flex items-center gap-1.5 font-bold text-[#2563EB]">
                          <WalletCards className="size-3.5 shrink-0" />
                          <span>{formatSalary(job.minSalary, job.maxSalary, job.currency)}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <MapPin className="size-3.5 shrink-0 text-slate-400" />
                          <span className="truncate">{job.location || "Toàn quốc"}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Clock className="size-3.5 shrink-0 text-slate-400" />
                          <span>Đăng {formatJobDate(job.publishedAt)}</span>
                        </div>
                      </div>

                      {/* Skills */}
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {job.skills.slice(0, 2).map((sk) => (
                          <span
                            key={sk.id}
                            className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600"
                          >
                            {sk.name}
                          </span>
                        ))}
                        {job.skills.length > 2 && (
                          <span className="rounded-md bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-400">
                            +{job.skills.length - 2}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                      <span className="text-[11px] text-slate-500 font-medium">
                        {job.applicantCount ? `${job.applicantCount} hồ sơ đã nộp` : "Chưa có ứng viên"}
                      </span>
                      <Link
                        href={`/candidate/jobs/${job.id}`}
                        className="inline-flex items-center gap-1 text-xs font-bold text-[#2563EB] hover:text-[#1d4ed8]"
                      >
                        Ứng tuyển
                        <ArrowUpRight className="size-3.5" />
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="text-center py-12 bg-white rounded-2xl border border-slate-200">
                <Briefcase className="size-10 text-slate-400 mx-auto mb-3" />
                <p className="text-sm font-medium text-slate-600">Đang chuẩn bị cập nhật danh sách việc làm mới...</p>
                <Button className="mt-4 bg-[#2563EB] hover:bg-[#1d4ed8]" asChild>
                  <Link href="/candidate">Khám phá Việc làm</Link>
                </Button>
              </div>
            )}
          </div>
        </section>

        {/* Featured High-Paying Jobs Section */}
        {hotJobs.length > 0 && (
          <section className="py-14 sm:py-20 bg-white border-y border-slate-200/80">
            <div className="container mx-auto px-4 sm:px-6 lg:px-8">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-8 gap-4">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-600">
                    <Flame className="size-4 text-amber-500" />
                    Đãi ngộ hấp dẫn
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-extrabold text-[#1F2937] mt-1">
                    Việc làm lương cao & Đãi ngộ tốt
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">
                    Các cơ hội nghề nghiệp thu nhập từ 20.000.000đ trở lên với chế độ phúc lợi toàn diện
                  </p>
                </div>
                <Link
                  href="/candidate?minSalary=20000000&sort=salary_desc"
                  className="inline-flex items-center gap-1.5 text-sm font-bold text-[#2563EB] hover:text-[#1d4ed8] group shrink-0"
                >
                  Xem tất cả việc làm lương cao
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                </Link>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {hotJobs.map((job) => (
                  <article
                    key={job.id}
                    className="relative flex flex-col justify-between rounded-2xl border-2 border-blue-100 bg-[#EFF6FF]/40 p-6 shadow-sm hover:border-[#3B82F6] hover:bg-white hover:shadow-md transition-all duration-200"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <CompanyLogo
                          name={job.company?.name || "Doanh nghiệp"}
                          logoUrl={job.company?.logoUrl}
                          className="size-12 rounded-xl border-slate-200 bg-white shrink-0 shadow-xs"
                        />
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-1 text-xs font-extrabold text-red-700">
                          <Flame className="size-3.5 fill-red-500 text-red-500" />
                          LƯƠNG CAO
                        </span>
                      </div>

                      <div className="mt-4">
                        <p className="text-xs font-medium text-slate-500 truncate">
                          {job.company?.name || "Doanh nghiệp uy tín"}
                        </p>
                        <Link
                          href={`/candidate/jobs/${job.id}`}
                          className="mt-1 line-clamp-2 block text-lg font-bold text-[#1F2937] hover:text-[#2563EB] transition"
                        >
                          {job.title}
                        </Link>
                      </div>

                      <div className="mt-4 rounded-xl bg-white border border-blue-100 p-3">
                        <p className="text-xs font-semibold text-slate-500">Mức lương cam kết:</p>
                        <p className="text-base font-extrabold text-[#2563EB] mt-0.5">
                          {formatSalary(job.minSalary, job.maxSalary, job.currency)}
                        </p>
                      </div>

                      <div className="mt-3.5 flex flex-wrap gap-2 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 font-medium">
                          <MapPin className="size-3.5 text-slate-400" />
                          {job.location || "Toàn quốc"}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 font-medium">
                          <Briefcase className="size-3.5 text-slate-400" />
                          {workingModelLabels[job.workingModel]}
                        </span>
                      </div>
                    </div>

                    <div className="mt-6 pt-4 border-t border-slate-200/80 flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-500">
                        {job.applicantCount ? `${job.applicantCount} ứng viên đang cạnh tranh` : "Vị trí tuyển mới"}
                      </span>
                      <Button
                        size="sm"
                        className="bg-[#2563EB] hover:bg-[#1d4ed8] text-white font-bold text-xs rounded-lg px-4"
                        asChild
                      >
                        <Link href={`/candidate/jobs/${job.id}`}>Xem chi tiết</Link>
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Featured Departments / Categories */}
        <section id="categories" className="py-16 sm:py-20 bg-slate-50/50">
          <div className="container mx-auto px-4 sm:px-6 lg:px-8">
            <SectionHeading
              title="Ngành nghề nổi bật"
              description="Khám phá các vị trí tuyển dụng theo lĩnh vực bạn quan tâm và có thế mạnh"
              centered
            />

            {categories.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 max-w-5xl mx-auto mt-8">
                {categories.map((cat) => (
                  <Link key={cat.id} href={`/candidate?categoryId=${cat.id}`}>
                    <Card className="hover:shadow-md hover:border-blue-300 transition-all cursor-pointer border-slate-200 group h-full bg-white">
                      <CardHeader className="flex flex-row items-center gap-4 pb-4">
                        <div className="h-12 w-12 rounded-xl bg-[#EFF6FF] flex items-center justify-center group-hover:bg-[#3B82F6] transition-colors">
                          <div className="group-hover:text-white transition-colors">
                            {getDepartmentIcon(cat.name)}
                          </div>
                        </div>
                        <div>
                          <CardTitle className="text-base sm:text-lg text-[#1F2937] group-hover:text-[#2563EB] transition-colors">
                            {cat.name}
                          </CardTitle>
                          <p className="text-xs text-slate-500 mt-1">Xem chi tiết các vị trí đang mở</p>
                        </div>
                      </CardHeader>
                    </Card>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="text-center text-slate-500 py-10">
                <p>Khám phá tất cả các vị trí việc làm đang mở trên hệ thống</p>
                <Button variant="outline" className="mt-4" asChild>
                  <Link href="/candidate">Xem danh sách việc làm</Link>
                </Button>
              </div>
            )}
          </div>
        </section>

        {/* Top Verified Employers */}
        <section className="py-16 sm:py-20 bg-white border-t border-slate-200">
          <div className="container mx-auto px-4 sm:px-6 lg:px-8">
            <div className="text-center max-w-2xl mx-auto mb-10">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#2563EB]">
                <ShieldCheck className="size-4" />
                Đối tác tuyển dụng tin cậy
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-[#1F2937] mt-1">
                Top Doanh nghiệp Hàng đầu
              </h2>
              <p className="text-sm text-slate-600 mt-2">
                Các doanh nghiệp uy tín được hệ thống SmartRecruit AI thẩm định hồ sơ pháp lý và quy trình tuyển dụng
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 max-w-5xl mx-auto">
              {TOP_EMPLOYERS.map((emp) => (
                <div
                  key={emp.name}
                  className="rounded-2xl border border-slate-200 bg-slate-50/50 p-5 hover:bg-white hover:border-blue-200 hover:shadow-md transition-all flex items-center gap-4"
                >
                  <div className="size-14 rounded-2xl bg-white border border-slate-200 flex items-center justify-center font-bold text-[#2563EB] text-xl shadow-xs shrink-0">
                    {emp.name.charAt(0)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <h3 className="text-sm font-bold text-[#1F2937] truncate">{emp.name}</h3>
                      <ShieldCheck className="size-4 text-[#2563EB] shrink-0" />
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5 truncate">{emp.industry}</p>
                    <div className="mt-2 flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#2563EB] bg-[#EFF6FF] px-2 py-0.5 rounded-md">
                        {emp.openRoles}
                      </span>
                      <Link
                        href={`/candidate?search=${encodeURIComponent(emp.name)}`}
                        className="text-xs font-bold text-slate-600 hover:text-[#2563EB]"
                      >
                        Khám phá việc làm &rarr;
                      </Link>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* AI CV-Matching Teaser Banner (Gate 4 Hook) */}
        <section className="py-16 sm:py-20 bg-[#1F2937] text-white relative overflow-hidden">
          <div className="absolute inset-0 bg-[radial-gradient(#3B82F6_1px,transparent_1px)] [background-size:24px_24px] opacity-15" />
          <div className="container mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
            <div className="max-w-3xl mx-auto text-center">
              <div className="inline-flex items-center gap-2 rounded-full border border-blue-400/30 bg-blue-500/10 px-4 py-1.5 text-xs font-semibold text-blue-300 mb-6">
                <Sparkles className="size-4 text-blue-400" />
                <span>Trải nghiệm công nghệ AI CV Matching</span>
              </div>

              <h2 className="text-2xl sm:text-3xl md:text-4xl font-extrabold tracking-tight mb-4">
                CV của bạn phù hợp bao nhiêu % với thị trường tuyển dụng?
              </h2>
              <p className="text-sm sm:text-base text-slate-300 max-w-2xl mx-auto mb-8 font-normal leading-relaxed">
                Tải CV lên để công nghệ AI phân tích điểm mạnh, bóc tách kỹ năng thiếu hụt và dự báo khoảng lương phù hợp nhất với năng lực của bạn trong 10 giây!
              </p>

              <div className="flex flex-col sm:flex-row gap-3 justify-center items-center">
                <Button
                  size="lg"
                  className="bg-[#2563EB] hover:bg-[#1d4ed8] text-white font-bold px-8 py-3 rounded-xl shadow-lg shadow-blue-500/30 w-full sm:w-auto text-sm sm:text-base"
                  asChild
                >
                  <Link href="/candidate">Khám phá việc làm & Thử nghiệm AI</Link>
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  className="border-slate-600 text-slate-200 hover:bg-slate-800 font-semibold px-6 py-3 rounded-xl w-full sm:w-auto text-sm sm:text-base"
                  asChild
                >
                  <Link href="/register/candidate">Đăng ký tài khoản ứng viên</Link>
                </Button>
              </div>

              <p className="mt-4 text-xs text-slate-400">
                Miễn phí 100% · Không bắt buộc thông tin thẻ · Bảo mật dữ liệu tuyệt đối
              </p>
            </div>
          </div>
        </section>

        {/* Call to Action */}
        <section className="py-20 bg-gradient-to-r from-[#2563EB] to-[#1d4ed8] text-white">
          <div className="container mx-auto px-4 sm:px-6 lg:px-8 text-center">
            <h2 className="text-2xl sm:text-3xl md:text-4xl font-extrabold mb-4">
              Sẵn sàng để phát triển sự nghiệp đỉnh cao?
            </h2>
            <p className="text-base sm:text-lg text-blue-100 max-w-2xl mx-auto mb-8">
              Tham gia ngay hôm nay để trải nghiệm công cụ tìm kiếm việc làm thông minh và kết nối trực tiếp với các nhà tuyển dụng hàng đầu.
            </p>
            <div className="flex flex-col sm:flex-row gap-4 justify-center">
              <Button
                size="lg"
                className="bg-white text-[#2563EB] hover:bg-blue-50 font-bold px-8 shadow-md"
                asChild
              >
                <Link href="/register/candidate">Tìm công việc phù hợp</Link>
              </Button>
              <Button
                size="lg"
                variant="outline"
                className="bg-transparent border-white text-white hover:bg-white/10 font-bold px-8"
                asChild
              >
                <Link href="/register/recruiter">Dành cho Nhà tuyển dụng</Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
