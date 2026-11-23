'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  FileText,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  fetchAuthenticatedEvidenceBlob,
  isProtectedEvidenceUrl,
  openAuthenticatedEvidence,
  resolveEvidenceUrl,
} from '@/lib/dispute-api';

export interface ZoomedEvidenceItem {
  rawUrl: string;
  resolvedUrl: string;
  displayUrl: string;
  fileName: string;
}

export function isImageEvidenceUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/^data:image\//i.test(trimmed)) return true;
  const cleaned = trimmed.split('?')[0].split('#')[0];
  return /\.(png|jpe?g|webp|gif)$/i.test(cleaned);
}

export function extractEvidenceFileName(url: string, index: number): string {
  const cleaned = url.trim().split('?')[0].split('#')[0];
  const segment = cleaned.split('/').pop() || '';
  if (!segment) return `Tài liệu #${index + 1}`;
  const parts = segment.split('_');
  return parts.length > 2 ? parts.slice(2).join('_') : segment;
}

interface AuthenticatedImageThumbnailProps {
  rawUrl: string;
  token: string;
  alt: string;
  label: string;
  fileName: string;
  onZoom: (item: ZoomedEvidenceItem) => void;
}

function AuthenticatedImageThumbnail({
  rawUrl,
  token,
  alt,
  label,
  fileName,
  onZoom,
}: AuthenticatedImageThumbnailProps) {
  const resolvedUrl = resolveEvidenceUrl(rawUrl);
  const needsAuthFetch = isProtectedEvidenceUrl(resolvedUrl);
  const fetchKey = `${resolvedUrl}::${token}`;

  const [fetchState, setFetchState] = useState<{
    key: string;
    objectUrl: string | null;
    failed: boolean;
  } | null>(null);

  useEffect(() => {
    if (!needsAuthFetch || !token) {
      return;
    }

    const controller = new AbortController();
    let createdObjectUrl: string | null = null;

    fetchAuthenticatedEvidenceBlob(resolvedUrl, token, controller.signal)
      .then(({ objectUrl }) => {
        if (controller.signal.aborted) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        createdObjectUrl = objectUrl;
        setFetchState({ key: fetchKey, objectUrl, failed: false });
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        console.error('Failed to load protected evidence image:', err);
        setFetchState({ key: fetchKey, objectUrl: null, failed: true });
      });

    return () => {
      controller.abort();
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [fetchKey, needsAuthFetch, resolvedUrl, token]);

  const loading =
    needsAuthFetch && Boolean(token) && fetchState?.key !== fetchKey;
  const failed = needsAuthFetch
    ? !token || (fetchState?.key === fetchKey && fetchState.failed)
    : false;
  const displayUrl = needsAuthFetch
    ? fetchState?.key === fetchKey
      ? fetchState.objectUrl
      : null
    : resolvedUrl;

  if (loading) {
    return (
      <div className="h-16 w-20 rounded-xl border border-slate-200 bg-[#EFF6FF] flex flex-col items-center justify-center gap-1 text-slate-500">
        <Loader2 className="size-4 animate-spin text-[#2563EB]" />
        <span className="text-3xs font-semibold text-slate-500">{label}</span>
      </div>
    );
  }

  if (failed || !displayUrl) {
    return (
      <button
        type="button"
        onClick={() => {
          openAuthenticatedEvidence(rawUrl, token, fileName).catch((err) =>
            toast.error(
              err instanceof Error ? err.message : 'Không thể mở tệp bằng chứng',
            ),
          );
        }}
        className="h-16 w-20 rounded-xl border border-rose-200 bg-rose-50/70 flex flex-col items-center justify-center gap-1 px-1 text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer"
        title="Không thể tải xem trước ảnh — bấm để thử mở"
      >
        <AlertCircle className="size-4 shrink-0" />
        <span className="text-3xs font-bold leading-tight text-center">
          Lỗi tải
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() =>
        onZoom({
          rawUrl,
          resolvedUrl,
          displayUrl,
          fileName,
        })
      }
      className="group relative rounded-xl border border-slate-200 overflow-hidden shadow-2xs hover:border-[#2563EB] transition-all bg-white cursor-pointer"
      title="Bấm để xem ảnh phóng to"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={displayUrl}
        alt={alt}
        className="h-16 w-20 object-cover group-hover:scale-105 transition-transform"
      />
      <span className="absolute bottom-0 inset-x-0 bg-slate-900/70 text-white text-3xs py-0.5 text-center font-bold">
        {label}
      </span>
    </button>
  );
}

interface AuthenticatedDocumentButtonProps {
  rawUrl: string;
  token: string;
  fileName: string;
}

function AuthenticatedDocumentButton({
  rawUrl,
  token,
  fileName,
}: AuthenticatedDocumentButtonProps) {
  const [opening, setOpening] = useState(false);

  const handleOpen = async () => {
    setOpening(true);
    try {
      await openAuthenticatedEvidence(rawUrl, token, fileName);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Không thể mở tệp bằng chứng',
      );
    } finally {
      setOpening(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleOpen}
      disabled={opening}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-2xs font-bold bg-white border border-slate-200 text-[#2563EB] hover:bg-[#EFF6FF] transition-colors shadow-2xs cursor-pointer disabled:opacity-60"
    >
      {opening ? (
        <Loader2 className="size-3.5 animate-spin text-[#2563EB]" />
      ) : (
        <FileText className="size-3.5 text-slate-500" />
      )}
      <span className="max-w-[150px] truncate">{fileName}</span>
      <ExternalLink className="size-2.5 text-slate-400" />
    </button>
  );
}

interface AuthenticatedEvidenceGalleryProps {
  urls: string[];
  token: string;
  altPrefix?: string;
  onZoomImage: (item: ZoomedEvidenceItem) => void;
}

export function AuthenticatedEvidenceGallery({
  urls,
  token,
  altPrefix = 'Bằng chứng',
  onZoomImage,
}: AuthenticatedEvidenceGalleryProps) {
  const cleanedUrls = urls.map((u) => u.trim()).filter(Boolean);
  if (cleanedUrls.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-2.5">
      {cleanedUrls.map((url, idx) => {
        const fileName = extractEvidenceFileName(url, idx);
        if (isImageEvidenceUrl(url)) {
          return (
            <AuthenticatedImageThumbnail
              key={`${url}-${idx}`}
              rawUrl={url}
              token={token}
              alt={`${altPrefix} #${idx + 1}`}
              label={`Ảnh #${idx + 1}`}
              fileName={fileName}
              onZoom={onZoomImage}
            />
          );
        }

        return (
          <AuthenticatedDocumentButton
            key={`${url}-${idx}`}
            rawUrl={url}
            token={token}
            fileName={fileName}
          />
        );
      })}
    </div>
  );
}

interface AuthenticatedEvidenceLightboxProps {
  item: ZoomedEvidenceItem | null;
  token: string;
  title?: string;
  onClose: () => void;
}

export function AuthenticatedEvidenceLightbox({
  item,
  token,
  title = 'Chứng Cứ Gốc Lưu Trữ Hệ Thống (Bất biến SHA-256)',
  onClose,
}: AuthenticatedEvidenceLightboxProps) {
  const [openingNewTab, setOpeningNewTab] = useState(false);

  if (!item) return null;

  const handleOpenNewTab = async () => {
    setOpeningNewTab(true);
    try {
      await openAuthenticatedEvidence(item.rawUrl, token, item.fileName);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Không thể mở ảnh trong tab mới',
      );
    } finally {
      setOpeningNewTab(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center bg-black/80 p-4 animate-in fade-in duration-200 font-sans"
      onClick={onClose}
    >
      <div
        className="relative max-w-4xl max-h-[90vh] bg-slate-900 rounded-2xl overflow-hidden shadow-2xl border border-slate-700 p-2 flex flex-col items-center"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-full flex items-center justify-between pb-2 px-2 text-white text-xs border-b border-slate-800">
          <span className="font-semibold flex items-center gap-1.5">
            <ShieldCheck className="size-4 text-emerald-400" />
            {title}
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleOpenNewTab}
              disabled={openingNewTab}
              className="inline-flex items-center gap-1 text-2xs text-[#3B82F6] hover:text-blue-300 underline cursor-pointer disabled:opacity-60"
            >
              {openingNewTab ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <ExternalLink className="size-3" />
              )}
              Mở trong tab mới
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
        <div className="p-2 overflow-auto max-h-[80vh] flex items-center justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={item.displayUrl}
            alt="Minh chứng phóng to"
            className="max-h-[75vh] w-auto max-w-full rounded-lg object-contain shadow-md"
          />
        </div>
      </div>
    </div>
  );
}
