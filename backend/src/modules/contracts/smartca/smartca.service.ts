import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma, SmartCaStatus } from '@prisma/client';
import { randomBytes, randomUUID, X509Certificate } from 'node:crypto';
import { PrismaService } from '../../../database/prisma.service';
import { SupabaseStorageService } from '../../../infrastructure/supabase/supabase-storage.service';
import { ContractsService } from '../contracts.service';
import { sha256, SmartCaGateway } from './smartca.gateway';
import { SmartCaPdfRejectedError, SmartCaPdfVerifier } from './smartca-pdf-verifier.service';

const BUCKET = 'contract-smartca-private';
const MAX_PDF = 15 * 1024 * 1024;
const statusFields = {
  id: true,
  side: true,
  status: true,
  createdAt: true,
  completedAt: true,
} as const;

@Injectable()
export class SmartCaService {
  private readonly logger = new Logger(SmartCaService.name);
  private readonly loggedCa = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: SupabaseStorageService,
    private readonly contracts: ContractsService,
    private readonly gateway: SmartCaGateway,
    private readonly verifier: SmartCaPdfVerifier,
  ) {}

  async upload(userId: string, file?: Express.Multer.File) {
    this.gateway.assertEnabled();
    const buffer = this.pdf(file?.buffer);
    const id = randomUUID();
    const objectPath = `unsigned/${id}.pdf`;
    await this.store(objectPath, buffer);
    try {
      await this.prisma.smartCaPdf.create({
        data: { id, ownerId: userId, objectPath, sha256: sha256(buffer) },
      });
    } catch (error) {
      await this.storage
        .removeResume(objectPath, BUCKET)
        .catch(() => undefined);
      throw error;
    }
    return { reference: `smartca:${id}`, fileName: file?.originalname };
  }

  async url(userId: string, contractId: string) {
    const context = await this.contracts.smartCaContext(userId, contractId);
    const latest = await this.prisma.smartCaAttempt.findFirst({
      where: { contractId, termsKey: context.termsKey, status: 'SUCCESS' },
      orderBy: { completedAt: 'desc' },
    });
    const objectPath =
      latest?.outputPath ??
      (await this.source(context.contract.contractPdfUrl)).objectPath;
    if (
      !(await this.storage.ensurePrivateBucket(BUCKET, 15, ['application/pdf']))
    ) {
      throw new ServiceUnavailableException('Kho PDF SmartCA chưa sẵn sàng.');
    }
    const result = await this.storage.createSignedDownloadUrl(objectPath, 60, {
      bucket: BUCKET,
    });
    return { url: result.signedUrl };
  }

  async connect(userId: string, contractId: string) {
    this.gateway.assertEnabled();
    await this.contracts.smartCaSigningContext(userId, contractId);
    const state = randomBytes(32).toString('base64url');
    const authorization = this.gateway.authorization(state);
    const data = {
      stateDigest: sha256(state),
      expiresAt: new Date(Date.now() + 10 * 60_000),
      consumedAt: null,
      tokenBox: null,
      tokenUntil: null,
    };
    await this.prisma.smartCaSession.upsert({
      where: { contractId_userId: { contractId, userId } },
      create: { contractId, userId, ...data },
      update: data,
    });
    return authorization;
  }

  async callback(code?: string, state?: string) {
    this.gateway.assertEnabled();
    if (
      !code ||
      code.length > 4096 ||
      !state ||
      !/^[a-zA-Z0-9_-]{43}$/.test(state)
    ) {
      throw new BadRequestException('Phiên kết nối SmartCA không hợp lệ.');
    }
    const stateDigest = sha256(state);
    const now = new Date();
    const result = await this.prisma.smartCaSession.updateMany({
      where: { stateDigest, consumedAt: null, expiresAt: { gt: now } },
      data: { consumedAt: now },
    });
    if (result.count !== 1)
      throw new BadRequestException(
        'Phiên kết nối đã hết hạn hoặc đã sử dụng.',
      );
    const token = await this.gateway.exchange(code);
    await this.prisma.smartCaSession.updateMany({
      where: { stateDigest },
      data: {
        tokenBox: this.gateway.seal(token.token),
        tokenUntil: token.expiresAt,
      },
    });
  }

  async credentials(userId: string, contractId: string) {
    this.gateway.assertEnabled();
    await this.contracts.smartCaSigningContext(userId, contractId);
    const token = await this.token(userId, contractId);
    const ids = await this.gateway.credentials(token);
    if (!Array.isArray(ids))
      throw new ServiceUnavailableException(
        'Danh sách chứng thư SmartCA không hợp lệ.',
      );
    const bindings = await this.prisma.smartCaBinding.findMany({
      where: { userId, revokedAt: null },
    });
    return Promise.all(
      ids.slice(0, 20).map(async (id) => {
        const info = await this.fingerprint(token, id);
        return {
          id,
          ...info,
          approved: bindings.some(
            (binding) => binding.fingerprint === info.fingerprint,
          ),
        };
      }),
    );
  }

  async bind(
    adminId: string,
    userId: string,
    fingerprint: string,
    approved: boolean,
  ) {
    this.gateway.assertEnabled();
    if (adminId === userId || !/^[a-f0-9]{64}$/.test(fingerprint)) {
      throw new BadRequestException(
        'Người duyệt hoặc mã chứng thư không hợp lệ.',
      );
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!user)
      throw new NotFoundException('Không tìm thấy tài khoản cần liên kết.');
    const now = new Date();
    return this.prisma.smartCaBinding.upsert({
      where: { userId_fingerprint: { userId, fingerprint } },
      create: {
        userId,
        fingerprint,
        approvedBy: adminId,
        revokedAt: approved ? null : now,
      },
      update: {
        approvedBy: adminId,
        approvedAt: now,
        revokedAt: approved ? null : now,
      },
    });
  }

  async status(userId: string, contractId: string) {
    const context = await this.contracts.smartCaContext(userId, contractId);
    const attempts = await this.prisma.smartCaAttempt.findMany({
      where: { contractId, termsKey: context.termsKey },
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: statusFields,
    });
    return {
      userId: context.side ? userId : null,
      side: context.side,
      contractStatus: context.contract.status,
      mock: this.gateway.mock,
      attempts,
    };
  }

  async start(
    userId: string,
    contractId: string,
    credentialId: string,
    accepted: boolean,
  ) {
    this.gateway.assertEnabled();
    if (
      accepted !== true ||
      typeof credentialId !== 'string' ||
      !credentialId ||
      credentialId.length > 200
    ) {
      throw new BadRequestException(
        'Chọn chứng thư và đồng ý với PDF cùng điều khoản ký số trước khi ký.',
      );
    }
    const ctx = await this.contracts.smartCaSigningContext(userId, contractId);
    const token = await this.token(userId, contractId);
    const { fingerprint } = await this.fingerprint(token, credentialId);
    if (!(await this.isBound(this.prisma, userId, fingerprint))) {
      throw new ForbiddenException(
        'Chứng thư SmartCA chưa được duyệt cho tài khoản này.',
      );
    }
    const first = await this.employerSuccess(contractId, ctx.termsKey);
    if (
      ctx.side === 'CANDIDATE' &&
      (!first?.outputPath || first.fingerprint === fingerprint)
    ) {
      throw new ConflictException(
        'Doanh nghiệp phải ký trước bằng chứng thư khác với ứng viên.',
      );
    }
    if (ctx.side === 'CANDIDATE' && first) {
      await this.assertEmployerEvidence(this.prisma, first, ctx.evidence);
    }
    const source = await this.source(ctx.contract.contractPdfUrl);
    if (ctx.sourcePdfHash && source.sha256 !== ctx.sourcePdfHash) {
      throw new ConflictException('PDF SmartCA không khớp với bản đã gửi cho ứng viên.');
    }
    const input =
      ctx.side === 'EMPLOYER'
        ? await this.read(source.objectPath, source.sha256)
        : await this.read(first!.outputPath!, first!.outputSha256!);
    let attempt;
    try {
      attempt = await this.prisma.smartCaAttempt.create({
        data: {
          contractId,
          userId,
          side: ctx.side,
          termsKey: ctx.termsKey,
          activeKey: `${contractId}:${ctx.termsKey}:${ctx.side}`,
          credentialId,
          fingerprint,
          inputSha256: sha256(input),
          evidence: ctx.evidence,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Đã có một lượt ký cho bên này trên phiên bản hợp đồng hiện tại.',
        );
      }
      throw error;
    }

    let tranId: string | undefined;
    try {
      const result = await this.gateway.sign(
        token,
        credentialId,
        attempt.id,
        input,
      );
      tranId = result.tranId;
      if (!tranId || typeof tranId !== 'string' || tranId.length > 200)
        throw new Error('Invalid provider transaction ID');
    } catch {
      await this.prisma.smartCaAttempt.updateMany({
        where: { id: attempt.id, status: 'SUBMITTING' },
        data: { status: 'NEEDS_RECONCILIATION' },
      });
      return this.prisma.smartCaAttempt.findUniqueOrThrow({
        where: { id: attempt.id },
        select: statusFields,
      });
    }
    await this.prisma.smartCaAttempt.updateMany({
      where: {
        id: attempt.id,
        status: { in: ['SUBMITTING', 'NEEDS_RECONCILIATION'] },
        tranId: null,
      },
      data: { tranId, status: 'PENDING' },
    });
    return this.prisma.smartCaAttempt.findUniqueOrThrow({
      where: { id: attempt.id },
      select: statusFields,
    });
  }

  async refresh(userId: string, contractId: string, id: string) {
    this.gateway.assertEnabled();
    const ctx = await this.contracts.smartCaContext(userId, contractId);
    const attempt = await this.prisma.smartCaAttempt.findFirst({
      where: { id, contractId, termsKey: ctx.termsKey, userId },
    });
    if (!attempt) throw new NotFoundException('Không tìm thấy lượt ký.');
    return this.reconcile(attempt);
  }

  async notify(refTranId: string, tranId: string) {
    if (
      !this.gateway.enabled ||
      typeof tranId !== 'string' ||
      !tranId ||
      tranId.length > 200
    )
      return;
    const attempt = await this.prisma.smartCaAttempt.findUnique({
      where: { id: refTranId },
    });
    if (!attempt) return;
    if (attempt.status === 'PENDING' && attempt.tranId === tranId) {
      await this.reconcile(attempt);
    } else if (
      !attempt.tranId &&
      ['SUBMITTING', 'NEEDS_RECONCILIATION'].includes(attempt.status)
    ) {
      const token = await this.token(attempt.userId, attempt.contractId);
      const result = await this.gateway.transaction(token, tranId);
      if (
        result.tranId !== tranId ||
        result.refTranId !== attempt.id ||
        result.credentialId !== attempt.credentialId
      )
        return;
      const saved = await this.prisma.smartCaAttempt.updateMany({
        where: {
          id: attempt.id,
          tranId: null,
          status: { in: ['SUBMITTING', 'NEEDS_RECONCILIATION'] },
        },
        data: { tranId, status: 'PENDING' },
      });
      if (saved.count)
        await this.reconcile({ ...attempt, tranId, status: 'PENDING' });
    }
  }

  async recover(attemptId: string, tranId: string) {
    this.gateway.assertEnabled();
    await this.notify(attemptId, tranId);
    const attempt = await this.prisma.smartCaAttempt.findUnique({ where: { id: attemptId } });
    if (attempt?.tranId !== tranId) {
      throw new ConflictException(
        'VNPT chưa xác nhận mã giao dịch này cho lượt ký.',
      );
    }
    if (attempt.status === 'NEEDS_RECONCILIATION') {
      const result = await this.reconcile(attempt);
      if (result.status === 'NEEDS_RECONCILIATION') {
        throw new ConflictException('PDF chưa đạt xác thực. Đối chiếu kết quả với VNPT trước khi mở lượt ký mới.');
      }
    }
  }

  async closeRejectedPdf(adminId: string, attemptId: string, tranId: string, note: string) {
    this.gateway.assertEnabled();
    await this.prisma.$transaction(async (tx) => {
      const attempt = await tx.smartCaAttempt.findUnique({
        where: { id: attemptId },
        select: { contractId: true },
      });
      if (!attempt) throw new NotFoundException('Không tìm thấy lượt ký.');
      await tx.$queryRaw`SELECT id FROM contracts WHERE id = ${attempt.contractId} FOR UPDATE`;
      const result = await tx.smartCaAttempt.updateMany({
        where: { id: attemptId, tranId, status: 'NEEDS_RECONCILIATION', activeKey: { not: null } },
        data: { status: 'FAILED', activeKey: null, completedAt: new Date() },
      });
      if (!result.count) throw new ConflictException('Lượt ký không còn chờ đối soát hoặc mã giao dịch không khớp.');
      await tx.contractHistory.create({
        data: {
          contractId: attempt.contractId,
          performedByUserId: adminId,
          action: 'SMARTCA_PDF_REJECTION_RESOLVED',
          note,
          snapshot: { attemptId, tranId },
        },
      });
    });
  }

  private async reconcile(attempt: Prisma.SmartCaAttemptGetPayload<object>) {
    const { id, tranId, contractId } = attempt;
    const existing = {
      id,
      side: attempt.side,
      status: attempt.status,
      createdAt: attempt.createdAt,
      completedAt: attempt.completedAt,
    };
    if (!tranId || (attempt.status !== 'PENDING' && attempt.status !== 'NEEDS_RECONCILIATION')) return existing;
    const token = await this.token(attempt.userId, contractId);
    const result = await this.gateway.transaction(token, tranId);
    if (
      result.tranId !== tranId ||
      result.refTranId !== id ||
      result.credentialId !== attempt.credentialId
    ) {
      throw new ServiceUnavailableException(
        'Kết quả SmartCA không khớp lượt ký.',
      );
    }
    if (result.tranStatus !== 1) {
      const terminal: Record<number, SmartCaStatus> = {
        4001: 'EXPIRED',
        4002: 'REJECTED',
        4003: 'FAILED',
        4004: 'FAILED',
      };
      const status = terminal[result.tranStatus];
      if (status) {
        await this.prisma.smartCaAttempt.updateMany({
          where: { id, status: attempt.status },
          data: { status, activeKey: null, completedAt: new Date() },
        });
      }
      return this.prisma.smartCaAttempt.findUniqueOrThrow({
        where: { id },
        select: statusFields,
      });
    }
    const output =
      result.documents?.length === 1
        ? result.documents[0].dataSigned
        : undefined;
    if (typeof output !== 'string') {
      throw new ServiceUnavailableException(
        'SmartCA chưa trả về PDF đã ký ở định dạng tích hợp.',
      );
    }
    if (output.length > Math.ceil(MAX_PDF / 3) * 4) {
      return this.flagRejectedPdf(attempt, 'INVALID_PDF');
    }
    const ctx = await this.contracts.smartCaSigningContext(
      attempt.userId,
      contractId,
    );
    if (ctx.termsKey !== attempt.termsKey)
      throw new ConflictException('Phiên bản hợp đồng đã thay đổi.');
    const first = await this.employerSuccess(contractId, attempt.termsKey);
    const source = await this.source(ctx.contract.contractPdfUrl);
    if (ctx.sourcePdfHash && source.sha256 !== ctx.sourcePdfHash) {
      throw new ConflictException('PDF SmartCA không khớp với bản đã gửi cho ứng viên.');
    }
    const inputPath =
      attempt.side === 'EMPLOYER' ? source.objectPath : first?.outputPath;
    if (!inputPath || (attempt.side === 'CANDIDATE' && !first)) {
      throw new ConflictException('Thiếu bản PDF đầu vào đã được xác nhận.');
    }
    const input = await this.read(inputPath, attempt.inputSha256);
    let bytes: Buffer;
    try {
      bytes = this.pdf(Buffer.from(output, 'base64'));
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      return this.flagRejectedPdf(attempt, 'INVALID_PDF');
    }
    try {
      await this.verifier.verify(
        input,
        bytes,
        attempt.side === 'EMPLOYER'
          ? [attempt.fingerprint]
          : [first!.fingerprint, attempt.fingerprint],
      );
    } catch (error) {
      if (!(error instanceof SmartCaPdfRejectedError)) throw error;
      return this.flagRejectedPdf(attempt, 'VERIFICATION_FAILED');
    }
    const outputPath = `signed/${id}-${randomUUID()}.pdf`;
    const outputSha256 = sha256(bytes);
    await this.store(outputPath, bytes);
    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        await this.contracts.lockApplicationForSigning(tx, contractId);
        await tx.$queryRaw`SELECT id FROM contracts WHERE id = ${contractId} FOR UPDATE`;
        if (attempt.side === 'CANDIDATE' && first) {
          await this.assertEmployerEvidence(tx, first, ctx.evidence, true);
        }
        if (
          !(await this.isBound(tx, attempt.userId, attempt.fingerprint, true))
        ) {
          throw new ForbiddenException(
            'Chứng thư SmartCA không còn được duyệt.',
          );
        }
        const saved = await tx.smartCaAttempt.updateMany({
          where: { id, status: attempt.status },
          data: {
            status: 'SUCCESS',
            outputPath,
            outputSha256,
            completedAt: new Date(),
          },
        });
        if (!saved.count) return false;
        await this.contracts.commitSmartCaSignature(tx, {
          ...attempt,
          outputSha256,
        });
        return true;
      });
      if (!updated)
        await this.storage
          .removeResume(outputPath, BUCKET)
          .catch(() => undefined);
    } catch (error) {
      await this.storage
        .removeResume(outputPath, BUCKET)
        .catch(() => undefined);
      throw error;
    }
    return this.prisma.smartCaAttempt.findUniqueOrThrow({
      where: { id },
      select: statusFields,
    });
  }

  private async flagRejectedPdf(
    attempt: Prisma.SmartCaAttemptGetPayload<object>,
    reason: 'INVALID_PDF' | 'VERIFICATION_FAILED',
  ) {
    if (attempt.status === 'PENDING') {
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM contracts WHERE id = ${attempt.contractId} FOR UPDATE`;
        const flagged = await tx.smartCaAttempt.updateMany({
          where: { id: attempt.id, status: 'PENDING' },
          data: { status: 'NEEDS_RECONCILIATION' },
        });
        if (!flagged.count) return;
        await tx.contractHistory.create({
          data: {
            contractId: attempt.contractId,
            action: 'SMARTCA_PDF_REJECTED',
            note: reason,
            snapshot: { attemptId: attempt.id, tranId: attempt.tranId },
          },
        });
      });
    }
    return this.prisma.smartCaAttempt.findUniqueOrThrow({
      where: { id: attempt.id },
      select: statusFields,
    });
  }

  private async assertEmployerEvidence(
    tx: Prisma.TransactionClient,
    first: { userId: string; fingerprint: string; evidence: Prisma.JsonValue },
    evidence: Record<string, unknown>,
    lock = false,
  ) {
    const earlier = first.evidence as Record<string, unknown>;
    if (
      Object.entries(evidence).some(([key, value]) => earlier[key] !== value) ||
      !(await this.isBound(tx, first.userId, first.fingerprint, lock))
    ) {
      throw new ConflictException(
        'Hồ sơ hoặc chứng thư của bên doanh nghiệp đã thay đổi.',
      );
    }
  }

  private async isBound(
    tx: Prisma.TransactionClient,
    userId: string,
    fingerprint: string,
    lock = false,
  ) {
    if (lock) {
      await tx.$queryRaw`SELECT fingerprint FROM smartca_bindings
        WHERE user_id = ${userId}::uuid AND fingerprint = ${fingerprint} AND revoked_at IS NULL FOR SHARE`;
    }
    return tx.smartCaBinding.findFirst({
      where: { userId, fingerprint, revokedAt: null },
    });
  }

  private employerSuccess(contractId: string, termsKey: string) {
    return this.prisma.smartCaAttempt.findFirst({
      where: { contractId, termsKey, side: 'EMPLOYER', status: 'SUCCESS' },
    });
  }

  private async token(userId: string, contractId: string) {
    const session = await this.prisma.smartCaSession.findUnique({
      where: { contractId_userId: { contractId, userId } },
    });
    if (
      !session?.tokenBox ||
      !session.tokenUntil ||
      session.tokenUntil <= new Date()
    ) {
      throw new ConflictException('Hãy kết nối lại với SmartCA.');
    }
    return this.gateway.unseal(session.tokenBox);
  }

  private async fingerprint(token: string, credentialId: string) {
    const info = await this.gateway.credential(token, credentialId);
    try {
      const encoded = info.cert?.certificates?.[0];
      if (!encoded || info.cert?.status !== 'VALID') throw new Error();
      const cert = new X509Certificate(
        Buffer.from(encoded.replace(/-----[^-]+-----|\s/g, ''), 'base64'),
      );
      const now = Date.now();
      if (!(
        Date.parse(cert.validFrom) <= now && Date.parse(cert.validTo) > now
      ))
        throw new Error();
      this.logCaChain(info.cert?.certificates?.slice(1) ?? []);
      return {
        fingerprint: sha256(cert.raw),
        subject: cert.subject,
        validTo: cert.validTo,
      };
    } catch {
      throw new BadRequestException(
        'Chứng thư SmartCA không hợp lệ hoặc đã hết hạn.',
      );
    }
  }

  /**
   * CA certificates are public. Log each one once per process as PEM so the operator
   * can build SMARTCA_TRUST_ROOTS from the CA that actually issued the certificates:
   *   docker compose logs core-service | grep -A40 'SmartCA CA certificate'
   */
  private logCaChain(encoded: string[]) {
    for (const item of encoded) {
      try {
        const der = Buffer.from(
          item.replace(/-----[^-]+-----|\s/g, ''),
          'base64',
        );
        const cert = new X509Certificate(der);
        const fingerprint = sha256(cert.raw);
        if (this.loggedCa.has(fingerprint)) continue;
        this.loggedCa.add(fingerprint);
        const pem = cert.toString().trim();
        this.logger.log(
          `SmartCA CA certificate subject="${cert.subject.replace(/\n/g, ', ')}" ` +
            `issuer="${cert.issuer.replace(/\n/g, ', ')}" ` +
            `selfSigned=${cert.subject === cert.issuer} sha256=${fingerprint}\n${pem}`,
        );
      } catch {
        // Logging is best-effort; it must never block signing.
      }
    }
  }

  private async source(reference: string | null) {
    const row = reference?.startsWith('smartca:')
      ? await this.prisma.smartCaPdf.findUnique({
          where: { id: reference.slice(8) },
        })
      : null;
    if (!row)
      throw new NotFoundException('Không tìm thấy PDF gốc của hợp đồng.');
    return row;
  }

  private async read(objectPath: string, digest: string) {
    const buffer = await this.storage.downloadObject(BUCKET, objectPath);
    if (!buffer || sha256(buffer) !== digest)
      throw new ConflictException('PDF SmartCA không khớp dữ liệu đã lưu.');
    return this.pdf(buffer);
  }

  private pdf(buffer?: Buffer) {
    if (
      !buffer ||
      buffer.length > MAX_PDF ||
      !buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))
    ) {
      throw new BadRequestException('Tệp cần là PDF hợp lệ và tối đa 15 MB.');
    }
    return buffer;
  }

  private store(objectPath: string, buffer: Buffer) {
    return this.storage.uploadObject({
      bucket: BUCKET,
      objectPath,
      buffer,
      mimeType: 'application/pdf',
      maxFileSizeMb: 15,
      allowedMimeTypes: ['application/pdf'],
      requirePrivateBucket: true,
    });
  }
}
