'use client';

import React from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';

interface AdminPaginationProps {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  className?: string;
}

export function AdminPagination({
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
  className = '',
}: AdminPaginationProps) {
  if (totalItems <= 0) return null;

  const startItem = Math.min((currentPage - 1) * pageSize + 1, totalItems);
  const endItem = Math.min(currentPage * pageSize, totalItems);

  // Generate page numbers to display
  const getPageNumbers = () => {
    const pages: (number | string)[] = [];
    const maxVisible = 5;

    if (totalPages <= maxVisible + 2) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (currentPage > 3) pages.push('...');

      const start = Math.max(2, currentPage - 1);
      const end = Math.min(totalPages - 1, currentPage + 1);

      for (let i = start; i <= end; i++) {
        pages.push(i);
      }

      if (currentPage < totalPages - 2) pages.push('...');
      pages.push(totalPages);
    }
    return pages;
  };

  return (
    <div
      className={`flex flex-col sm:flex-row items-center justify-between gap-4 py-3 px-4 border-t border-[#E2E8F0] bg-white text-xs font-sans ${className}`}
    >
      <div className="flex items-center gap-3 text-slate-500">
        <span>
          Hiển thị <strong className="text-[#1F2937]">{startItem}</strong> -{' '}
          <strong className="text-[#1F2937]">{endItem}</strong> trong tổng số{' '}
          <strong className="text-[#1F2937]">{totalItems}</strong> kết quả
        </span>

        {onPageSizeChange && (
          <div className="flex items-center gap-1.5 ml-2">
            <span>Mỗi trang:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                onPageSizeChange(Number(e.target.value));
                onPageChange(1);
              }}
              className="border border-[#CBD5E1] rounded-lg px-2 py-1 bg-white text-[#1F2937] font-medium focus:outline-none focus:ring-1 focus:ring-[#2563EB]"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onPageChange(1)}
          disabled={currentPage <= 1}
          aria-label="Trang đầu"
          className="p-1.5 rounded-lg border border-[#E2E8F0] text-slate-600 hover:bg-[#EFF6FF] hover:text-[#2563EB] disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-600 transition"
        >
          <ChevronsLeft className="size-4" />
        </button>

        <button
          type="button"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage <= 1}
          aria-label="Trang trước"
          className="p-1.5 rounded-lg border border-[#E2E8F0] text-slate-600 hover:bg-[#EFF6FF] hover:text-[#2563EB] disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-600 transition"
        >
          <ChevronLeft className="size-4" />
        </button>

        <div className="flex items-center gap-1 mx-1">
          {getPageNumbers().map((p, idx) =>
            typeof p === 'string' ? (
              <span key={`dots-${idx}`} className="px-1.5 text-slate-400">
                ...
              </span>
            ) : (
              <button
                key={p}
                type="button"
                onClick={() => onPageChange(p)}
                className={`min-w-8 h-8 rounded-lg text-xs font-bold transition flex items-center justify-center ${
                  p === currentPage
                    ? 'bg-[#2563EB] text-white shadow-sm'
                    : 'text-[#1F2937] hover:bg-[#EFF6FF] hover:text-[#2563EB]'
                }`}
              >
                {p}
              </button>
            )
          )}
        </div>

        <button
          type="button"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage >= totalPages}
          aria-label="Trang sau"
          className="p-1.5 rounded-lg border border-[#E2E8F0] text-slate-600 hover:bg-[#EFF6FF] hover:text-[#2563EB] disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-600 transition"
        >
          <ChevronRight className="size-4" />
        </button>

        <button
          type="button"
          onClick={() => onPageChange(totalPages)}
          disabled={currentPage >= totalPages}
          aria-label="Trang cuối"
          className="p-1.5 rounded-lg border border-[#E2E8F0] text-slate-600 hover:bg-[#EFF6FF] hover:text-[#2563EB] disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-600 transition"
        >
          <ChevronsRight className="size-4" />
        </button>
      </div>
    </div>
  );
}
