"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  adminListPackages,
  adminUpdatePackage,
  formatVnd,
  type ServicePackage,
} from "@/lib/billing-api";

type EditableServicePackage = ServicePackage & {
  audience?: "EMPLOYER" | "CANDIDATE";
  durationDays?: number | null;
  monthlyJobCreateLimit?: number | null;
  maxApplicantsPerJob?: number | null;
  cvUnlockQuota?: number | null;
  jdFitQuota?: number | null;
  mockInterviewQuota?: number | null;
};

type PackageDraft = {
  priceVnd: number;
  isActive: boolean;
  name: string;
  durationDays: number;
  monthlyJobCreateLimit: number | null;
  maxApplicantsPerJob: number | null;
  cvUnlockQuota: number | null;
  jdFitQuota: number | null;
  mockInterviewQuota: number | null;
};

function buildDraft(pkg: EditableServicePackage): PackageDraft {
  return {
    priceVnd: pkg.priceVnd,
    isActive: pkg.isActive,
    name: pkg.name,
    durationDays: pkg.durationDays ?? 30,
    monthlyJobCreateLimit: pkg.monthlyJobCreateLimit ?? null,
    maxApplicantsPerJob: pkg.maxApplicantsPerJob ?? null,
    cvUnlockQuota: pkg.cvUnlockQuota ?? null,
    jdFitQuota: pkg.jdFitQuota ?? null,
    mockInterviewQuota: pkg.mockInterviewQuota ?? null,
  };
}

function parseNullableInt(val: string): number | null {
  if (val.trim() === "") return null;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

export default function AdminPackagesPage() {
  const [token, setToken] = useState("");
  const [packages, setPackages] = useState<EditableServicePackage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, PackageDraft>>({});

  useEffect(() => {
    const load = async () => {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) {
        setError("Vui lòng đăng nhập admin.");
        return;
      }
      setToken(session.access_token);
      try {
        const data = (await adminListPackages(
          session.access_token,
        )) as EditableServicePackage[];
        setPackages(data);
        setDrafts(
          Object.fromEntries(data.map((pkg) => [pkg.id, buildDraft(pkg)])),
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : "Không tải được gói.");
      }
    };
    void load();
  }, []);

  const save = async (pkg: EditableServicePackage) => {
    const draft = drafts[pkg.id];
    if (!draft || !token) return;
    setSavingId(pkg.id);
    setError(null);
    try {
      const payload = {
        priceVnd: draft.priceVnd,
        isActive: draft.isActive,
        name: draft.name,
        durationDays: draft.durationDays,
        monthlyJobCreateLimit: draft.monthlyJobCreateLimit,
        maxApplicantsPerJob: draft.maxApplicantsPerJob,
        cvUnlockQuota: draft.cvUnlockQuota,
        jdFitQuota: draft.jdFitQuota,
        mockInterviewQuota: draft.mockInterviewQuota,
      } as Parameters<typeof adminUpdatePackage>[2];

      const updated = (await adminUpdatePackage(
        token,
        pkg.id,
        payload,
      )) as EditableServicePackage;
      setPackages((prev) =>
        prev.map((item) => (item.id === pkg.id ? updated : item)),
      );
      setDrafts((prev) => ({
        ...prev,
        [pkg.id]: buildDraft(updated),
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lưu thất bại.");
    } finally {
      setSavingId(null);
    }
  };

  const isCandidatePkg = (pkg: EditableServicePackage) =>
    pkg.audience === "CANDIDATE" || pkg.code.startsWith("CANDIDATE");

  const employerPackages = packages.filter((pkg) => !isCandidatePkg(pkg));
  const candidatePackages = packages.filter((pkg) => isCandidatePkg(pkg));

  const renderPackageCard = (pkg: EditableServicePackage) => {
    const draft = drafts[pkg.id] ?? buildDraft(pkg);
    const isFreeTier =
      pkg.code === "HR_FREE" || pkg.code === "CANDIDATE_FREE";
    const isCandidate = isCandidatePkg(pkg);

    return (
      <div
        key={pkg.id}
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <p className="text-xs font-semibold uppercase text-slate-500">
                {pkg.code}
              </p>
              <span className="rounded-md bg-[#EFF6FF] px-2 py-0.5 text-[11px] font-semibold text-[#2563EB]">
                {isCandidate ? "CANDIDATE" : "EMPLOYER"}
              </span>
            </div>
            <input
              value={draft.name}
              onChange={(e) =>
                setDrafts((prev) => ({
                  ...prev,
                  [pkg.id]: { ...draft, name: e.target.value },
                }))
              }
              className="mt-1 w-full max-w-md rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={draft.isActive}
              onChange={(e) =>
                setDrafts((prev) => ({
                  ...prev,
                  [pkg.id]: { ...draft, isActive: e.target.checked },
                }))
              }
            />
            Đang bán
          </label>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-sm">
            <span className="mb-1 block text-slate-500">Giá (VND)</span>
            <input
              type="number"
              min={0}
              value={draft.priceVnd}
              disabled={isFreeTier}
              onChange={(e) =>
                setDrafts((prev) => ({
                  ...prev,
                  [pkg.id]: {
                    ...draft,
                    priceVnd: Number(e.target.value || 0),
                  },
                }))
              }
              className="w-full rounded-lg border border-slate-200 px-3 py-2 disabled:bg-slate-100 disabled:text-slate-500"
            />
            <span className="mt-1 block text-xs text-slate-400">
              Hiện tại: {formatVnd(pkg.priceVnd)}
            </span>
          </label>

          <label className="text-sm">
            <span className="mb-1 block text-slate-500">
              Thời hạn gói (ngày)
            </span>
            <input
              type="number"
              min={1}
              value={draft.durationDays}
              onChange={(e) =>
                setDrafts((prev) => ({
                  ...prev,
                  [pkg.id]: {
                    ...draft,
                    durationDays: Math.max(1, Number(e.target.value || 30)),
                  },
                }))
              }
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </label>

          {!isCandidate ? (
            <>
              <label className="text-sm">
                <span className="mb-1 block text-slate-500">
                  Giới hạn tạo tin / tháng (trống = không giới hạn)
                </span>
                <input
                  type="number"
                  min={0}
                  value={draft.monthlyJobCreateLimit ?? ""}
                  placeholder="Không giới hạn"
                  onChange={(e) =>
                    setDrafts((prev) => ({
                      ...prev,
                      [pkg.id]: {
                        ...draft,
                        monthlyJobCreateLimit: parseNullableInt(e.target.value),
                      },
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </label>

              <label className="text-sm">
                <span className="mb-1 block text-slate-500">
                  Ứng viên tối đa / tin (trống = không giới hạn)
                </span>
                <input
                  type="number"
                  min={0}
                  value={draft.maxApplicantsPerJob ?? ""}
                  placeholder="Không giới hạn"
                  onChange={(e) =>
                    setDrafts((prev) => ({
                      ...prev,
                      [pkg.id]: {
                        ...draft,
                        maxApplicantsPerJob: parseNullableInt(e.target.value),
                      },
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </label>

              <label className="text-sm">
                <span className="mb-1 block text-slate-500">
                  Quota mở khóa CV (trống = không giới hạn)
                </span>
                <input
                  type="number"
                  min={0}
                  value={draft.cvUnlockQuota ?? ""}
                  placeholder="Không giới hạn"
                  onChange={(e) =>
                    setDrafts((prev) => ({
                      ...prev,
                      [pkg.id]: {
                        ...draft,
                        cvUnlockQuota: parseNullableInt(e.target.value),
                      },
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </label>
            </>
          ) : (
            <>
              <label className="text-sm">
                <span className="mb-1 block text-slate-500">
                  Quota chấm độ phù hợp JD (jdFitQuota)
                </span>
                <input
                  type="number"
                  min={0}
                  value={draft.jdFitQuota ?? ""}
                  placeholder="Không giới hạn"
                  onChange={(e) =>
                    setDrafts((prev) => ({
                      ...prev,
                      [pkg.id]: {
                        ...draft,
                        jdFitQuota: parseNullableInt(e.target.value),
                      },
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </label>

              <label className="text-sm">
                <span className="mb-1 block text-slate-500">
                  Quota phỏng vấn thử AI (mockInterviewQuota) — mỗi lượt trừ khi tạo phòng
                </span>
                <input
                  type="number"
                  min={0}
                  value={draft.mockInterviewQuota ?? ""}
                  placeholder="Không giới hạn"
                  onChange={(e) =>
                    setDrafts((prev) => ({
                      ...prev,
                      [pkg.id]: {
                        ...draft,
                        mockInterviewQuota: parseNullableInt(e.target.value),
                      },
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </label>
            </>
          )}

          <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
            <p>AI ranking: {pkg.aiRanking ? "Có" : "Không"}</p>
            <p>Lọc nâng cao: {pkg.advancedFilters ? "Có" : "Không"}</p>
            <p>Dashboard: {pkg.recruitmentStats ? "Có" : "Không"}</p>
            <p>Talent pool: {pkg.talentPoolAccess ? "Có" : "Không"}</p>
            <p>
              Max tin active:{" "}
              {pkg.maxActiveJobs === null ? "Không giới hạn" : pkg.maxActiveJobs}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void save(pkg)}
          disabled={savingId === pkg.id}
          className="mt-4 rounded-xl bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-blue-600 disabled:opacity-50"
        >
          {savingId === pkg.id ? "Đang lưu..." : "Lưu thay đổi"}
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#1F2937]">
          Cấu hình gói dịch vụ (HR & Ứng viên)
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Chỉnh giá, hạn mức sử dụng (quota) và bật/tắt gói dịch vụ cho Nhà tuyển
          dụng (EMPLOYER) và Ứng viên (CANDIDATE). Không thay đổi mã gói hệ thống.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <section className="space-y-4">
        <h2 className="text-lg font-bold text-[#1F2937]">
          Gói dành cho Nhà tuyển dụng (EMPLOYER)
        </h2>
        <div className="space-y-4">
          {employerPackages.map((pkg) => renderPackageCard(pkg))}
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-bold text-[#1F2937]">
          Gói dành cho Ứng viên (CANDIDATE)
        </h2>
        <div className="space-y-4">
          {candidatePackages.map((pkg) => renderPackageCard(pkg))}
        </div>
      </section>
    </div>
  );
}
