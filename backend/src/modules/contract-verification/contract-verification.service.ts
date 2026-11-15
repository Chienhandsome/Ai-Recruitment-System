import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, VerificationKind, VerificationStatus } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { SupabaseStorageService } from '../../infrastructure/supabase/supabase-storage.service';

const DOCUMENT_MIME_TYPES = ['application/pdf', 'image/png', 'image/jpeg'];
const BUCKET = 'contract-verification-private';
const publicFields = {
  id: true,
  kind: true,
  status: true,
  legalName: true,
  registration: true,
  authority: true,
  expiresAt: true,
  reviewedAt: true,
  reason: true,
  createdAt: true,
} satisfies Prisma.ContractVerificationSelect;

@Injectable()
export class ContractVerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: SupabaseStorageService,
  ) {}

  private async scope(userId: string, kind: VerificationKind) {
    if (kind === 'CANDIDATE') {
      const profile = await this.prisma.candidateProfile.findUnique({
        where: { userId },
        select: { id: true },
      });
      if (!profile)
        throw new ForbiddenException('Không tìm thấy hồ sơ ứng viên.');
      return `CANDIDATE:${profile.id}`;
    }
    const recruiter = await this.prisma.recruiterProfile.findUnique({
      where: { userId },
      select: { companyId: true },
    });
    if (!recruiter?.companyId)
      throw new ForbiddenException(
        'Hãy liên kết tài khoản với doanh nghiệp trước.',
      );
    return kind === 'COMPANY'
      ? `COMPANY:${recruiter.companyId}`
      : `SIGNER:${recruiter.companyId}:${userId}`;
  }

  async status(userId: string, kind: VerificationKind) {
    const scopeKey = await this.scope(userId, kind);
    const latest = await this.prisma.contractVerification.findFirst({
      where: { scopeKey, submittedById: userId },
      orderBy: { createdAt: 'desc' },
      select: publicFields,
    });
    const active = await this.prisma.contractVerification.findFirst({
      where: { scopeKey, status: 'APPROVED' },
      orderBy: { reviewedAt: 'desc' },
      select: { expiresAt: true },
    });
    return {
      latest,
      verified:
        !!active && (!active.expiresAt || active.expiresAt > new Date()),
    };
  }

  async submit(
    userId: string,
    kind: VerificationKind,
    input: Record<string, unknown>,
    file?: Express.Multer.File,
  ) {
    const scopeKey = await this.scope(userId, kind);
    if (
      await this.prisma.contractVerification.findUnique({
        where: { activeKey: scopeKey },
      })
    ) {
      throw new ConflictException('Hồ sơ đang chờ duyệt.');
    }
    const field = (key: string) =>
      String(typeof input[key] === 'string' ? input[key] : '').trim();
    const legalName = field('legalName');
    const registration = kind === 'COMPANY' ? field('registration') : null;
    const authority = kind === 'SIGNER' ? field('authority') : null;
    const expiration = kind === 'SIGNER' ? field('expiresAt') : '';
    const expiresAt = expiration ? new Date(expiration) : null;
    if (
      !legalName ||
      legalName.length > 200 ||
      (kind === 'COMPANY' && (!registration || registration.length > 40))
    ) {
      throw new BadRequestException(
        'Vui lòng cung cấp tên pháp lý và mã doanh nghiệp nếu có yêu cầu.',
      );
    }
    if (
      kind === 'SIGNER' &&
      authority !== 'REPRESENTATIVE' &&
      authority !== 'DELEGATE'
    ) {
      throw new BadRequestException('Vui lòng chọn căn cứ ký hợp đồng.');
    }
    if (expiresAt && !(expiresAt > new Date()))
      throw new BadRequestException('Ngày hết hạn phải ở tương lai.');

    if (!file?.buffer.length)
      throw new BadRequestException('Vui lòng nộp tài liệu.');
    const mimeType =
      file.buffer.subarray(0, 5).toString() === '%PDF-'
        ? 'application/pdf'
        : file.buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
          ? 'image/png'
          : file.buffer.subarray(0, 3).toString('hex') === 'ffd8ff'
            ? 'image/jpeg'
            : null;
    if (!mimeType)
      throw new BadRequestException('Chỉ chấp nhận PDF, PNG hoặc JPEG.');
    const objectPath = `${randomUUID()}.${mimeType === 'application/pdf' ? 'pdf' : mimeType.split('/')[1]}`;
    await this.storage.uploadObject({
      bucket: BUCKET,
      objectPath,
      buffer: file.buffer,
      mimeType,
      maxFileSizeMb: 10,
      allowedMimeTypes: DOCUMENT_MIME_TYPES,
      requirePrivateBucket: true,
    });
    try {
      return await this.prisma.contractVerification.create({
        data: {
          kind,
          scopeKey,
          activeKey: scopeKey,
          submittedById: userId,
          legalName,
          registration,
          authority,
          expiresAt,
          objectPath,
        },
        select: publicFields,
      });
    } catch (error) {
      await this.storage
        .removeResume(objectPath, BUCKET)
        .catch(() => undefined);
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Hồ sơ đang chờ duyệt.');
      }
      throw error;
    }
  }

  async signingEvidence(
    db: Prisma.TransactionClient,
    application: {
      candidate: { id: string };
      job: {
        recruiter: { userId: string; company: { id: string } | null } | null;
      };
    },
    employerUserId?: string,
    lock = false,
  ) {
    const recruiter = application.job.recruiter;
    if (!recruiter?.company)
      throw new ConflictException('Hợp đồng chưa có doanh nghiệp để xác minh.');
    if (employerUserId && recruiter.userId !== employerUserId) {
      throw new ForbiddenException(
        'Tài khoản này chưa được chỉ định ký hợp đồng.',
      );
    }
    const scopes = [
      `CANDIDATE:${application.candidate.id}`,
      `COMPANY:${recruiter.company.id}`,
      `SIGNER:${recruiter.company.id}:${recruiter.userId}`,
    ];
    if (lock) {
      await db.$queryRaw`SELECT id FROM contract_verifications
        WHERE scope_key IN (${Prisma.join(scopes)}) AND status = 'APPROVED'
        ORDER BY id FOR SHARE`;
    }
    const records = await db.contractVerification.findMany({
      where: { scopeKey: { in: scopes }, status: 'APPROVED' },
      orderBy: { reviewedAt: 'desc' },
      select: { id: true, scopeKey: true, legalName: true, expiresAt: true },
    });
    const [candidate, company, signer] = scopes.map((key) =>
      records.find((row) => row.scopeKey === key),
    );
    if (!candidate)
      throw new ConflictException(
        'Ứng viên cần hoàn tất xác minh danh tính trước khi ký.',
      );
    if (!company)
      throw new ConflictException(
        'Doanh nghiệp cần hoàn tất xác minh trước khi ký.',
      );
    if (!signer || (signer.expiresAt && signer.expiresAt <= new Date())) {
      throw new ConflictException(
        'Người ký phía doanh nghiệp cần quyền ký đã được duyệt và còn hiệu lực.',
      );
    }
    return {
      candidateId: candidate.id,
      candidateName: candidate.legalName,
      companyId: company.id,
      companyName: company.legalName,
      signerId: signer.id,
      signerName: signer.legalName,
      signerUserId: recruiter.userId,
    };
  }

  queue(status: VerificationStatus) {
    return this.prisma.contractVerification.findMany({
      where: { status },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: { ...publicFields, scopeKey: true, submittedById: true },
    });
  }

  async document(id: string, ownerId?: string) {
    const record = await this.prisma.contractVerification.findFirst({
      where: { id, ...(ownerId ? { submittedById: ownerId } : {}) },
    });
    if (!record) throw new NotFoundException('Không tìm thấy tài liệu.');
    if (
      !(await this.storage.ensurePrivateBucket(BUCKET, 10, DOCUMENT_MIME_TYPES))
    ) {
      throw new NotFoundException('Kho tài liệu riêng tư chưa sẵn sàng.');
    }
    const url = await this.storage.createSignedDownloadUrl(
      record.objectPath,
      60,
      { bucket: BUCKET, download: record.objectPath },
    );
    if (!url) throw new NotFoundException('Không tìm thấy tài liệu.');
    return { url: url.signedUrl };
  }

  async review(
    id: string,
    reviewer: string,
    decision: 'APPROVED' | 'REJECTED' | 'REVOKED',
    reason: unknown,
  ) {
    const note = typeof reason === 'string' ? reason.trim() : '';
    if (note.length > 500 || (decision !== 'APPROVED' && !note)) {
      throw new BadRequestException('Vui lòng ghi lý do, tối đa 500 ký tự.');
    }
    return this.prisma.$transaction(async (tx) => {
      const record = await tx.contractVerification.findUnique({
        where: { id },
      });
      if (!record)
        throw new NotFoundException('Không tìm thấy hồ sơ xác minh.');
      if (record.submittedById === reviewer)
        throw new ForbiddenException('Không thể tự duyệt hồ sơ của mình.');
      if (decision === 'APPROVED' && record.kind === 'SIGNER') {
        const recruiter = await tx.recruiterProfile.findUnique({
          where: { userId: record.submittedById },
        });
        if (
          !recruiter?.companyId ||
          record.scopeKey !==
            `SIGNER:${recruiter.companyId}:${record.submittedById}` ||
          (record.expiresAt && record.expiresAt <= new Date()) ||
          !(await tx.contractVerification.findFirst({
            where: {
              scopeKey: `COMPANY:${recruiter.companyId}`,
              status: 'APPROVED',
            },
          }))
        ) {
          throw new ConflictException(
            'Doanh nghiệp hoặc quyền đại diện hiện chưa đủ điều kiện.',
          );
        }
      }
      const result = await tx.contractVerification.updateMany({
        where: { id, status: decision === 'REVOKED' ? 'APPROVED' : 'PENDING' },
        data: {
          status: decision,
          activeKey: null,
          reviewedById: reviewer,
          reviewedAt: new Date(),
          reason: note || null,
        },
      });
      if (result.count !== 1)
        throw new ConflictException('Trạng thái hồ sơ đã thay đổi.');
      if (decision === 'APPROVED') {
        await tx.contractVerification.updateMany({
          where: {
            scopeKey: record.scopeKey,
            id: { not: id },
            status: 'APPROVED',
          },
          data: { status: 'REVOKED' },
        });
      }
      return tx.contractVerification.findUniqueOrThrow({
        where: { id },
        select: publicFields,
      });
    });
  }
}
