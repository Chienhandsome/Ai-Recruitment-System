import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  ApplicationStage,
  ContractSigningMethod,
  ContractStatus,
  JobCloseReason,
  JobStatus,
  OfferStatus,
  Prisma,
  WarrantyClaimStatus,
} from '@prisma/client';
import { ContractsService } from './contracts.service';

describe('ContractsService concurrency & transaction safety', () => {
  const baseContract = {
    id: 'contract-1',
    contractNumber: 'HDLD-20261115-1001',
    applicationId: 'app-1',
    status: ContractStatus.APPROVED as ContractStatus,
    jobTitle: 'Backend Engineer',
    salary: { toString: () => '30000000' },
    currency: 'VND',
    startDate: new Date('2026-12-01T00:00:00Z'),
    version: 1,
    updatedAt: new Date('2026-11-15T00:00:00Z'),
    candidateSignatureUrl: null as string | null,
    candidateSignedAt: null as Date | null,
    candidateSignerIp: null as string | null,
    candidateSignerUserAgent: null as string | null,
    candidateOtpVerifiedAt: null as Date | null,
    employerSignatureUrl: null as string | null,
    employerSignedAt: null as Date | null,
    employerSignerIp: null as string | null,
    employerSignerUserAgent: null as string | null,
    employerOtpVerifiedAt: null as Date | null,
    auditCertificate: null as any,
    histories: [],
    application: {
      id: 'app-1',
      candidate: {
        userId: 'cand-user-1',
        fullName: 'Nguyen Van A',
        email: 'cand@example.com',
        phone: '0900000001',
        user: { email: 'cand@example.com' },
      },
      job: {
        id: 'job-1',
        title: 'Backend Engineer',
        targetHires: 2,
        autoCloseOnQuota: true,
        status: JobStatus.PUBLISHED,
        recruiter: {
          userId: 'rec-user-1',
          company: { name: 'TechCorp' },
          user: { fullName: 'HR One', email: 'hr@example.com' },
        },
      },
    },
  };

  function buildServiceHarness(
    verification?: ConstructorParameters<typeof ContractsService>[5],
    signingMethod: ContractSigningMethod = ContractSigningMethod.ELECTRONIC,
  ) {
    let contractRow = { ...baseContract, signingMethod };
    let otpRow = {
      id: 'otp-cand-1',
      contractId: 'contract-1',
      userId: 'cand-user-1',
      email: 'cand@example.com',
      // Stored as requestContractOtp writes it: the SHA-256 hash, not the code.
      otpCode: crypto.createHash('sha256').update('123456').digest('hex'),
      verificationKey: null as string | null,
      attempts: 0,
      isUsed: false,
      expiresAt: new Date(Date.now() + 300_000),
      createdAt: new Date(),
    };
    const appRows: Record<string, any> = {
      'app-1': {
        id: 'app-1',
        jobId: 'job-1',
        currentStage: ApplicationStage.OFFERED,
        offer: { status: OfferStatus.ACCEPTED },
        job: contractRow.application.job,
      },
    };
    let jobRow = {
      id: 'job-1',
      title: 'Backend Engineer',
      targetHires: 2,
      autoCloseOnQuota: true,
      status: JobStatus.PUBLISHED as JobStatus,
      closeReason: null as JobCloseReason | null,
      closedAt: null as Date | null,
      recruiter: { userId: 'rec-user-1' },
    };

    const cloneAll = () => ({
      contractRow: { ...contractRow },
      otpRow: { ...otpRow },
      appRows: JSON.parse(JSON.stringify(appRows)),
      jobRow: { ...jobRow },
    });

    const restoreAll = (snap: ReturnType<typeof cloneAll>) => {
      contractRow = snap.contractRow;
      otpRow = snap.otpRow;
      Object.assign(appRows, snap.appRows);
      jobRow = snap.jobRow;
    };

    const queryRawCalls: string[] = [];

    const prisma: any = {
      $queryRaw: jest.fn(async (strings: TemplateStringsArray) => {
        queryRawCalls.push(strings.join('?'));
        return [{ id: 'locked' }];
      }),
      contract: {
        findUniqueOrThrow: jest.fn(async () => ({ ...contractRow })),
        findUnique: jest.fn(async () => ({ ...contractRow })),
        update: jest.fn(async ({ data }: any) => {
          contractRow = { ...contractRow, ...data };
          return { ...contractRow };
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          if (where.version !== undefined && where.version !== contractRow.version) {
            return { count: 0 };
          }
          const next = { ...contractRow, ...data };
          if (data.version?.increment) {
            next.version = contractRow.version + data.version.increment;
          }
          contractRow = next;
          return { count: 1 };
        }),
      },
      contractSigningOtp: {
        findFirst: jest.fn(async () => (otpRow.isUsed ? null : { ...otpRow })),
        update: jest.fn(async ({ data }: any) => {
          otpRow = { ...otpRow, ...data };
          return { ...otpRow };
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          if (where.isUsed !== undefined && where.isUsed !== otpRow.isUsed) {
            return { count: 0 };
          }
          otpRow = { ...otpRow, ...data };
          return { count: 1 };
        }),
      },
      contractSignedOutbox: { create: jest.fn().mockResolvedValue({ id: 'event-1' }) },
      contractRevision: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn(), update: jest.fn() },
      contractHistory: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'hist-1' }),
      },
      application: {
        findUnique: jest.fn(async ({ where }: any) => appRows[where.id] ?? null),
        update: jest.fn(async ({ where, data }: any) => {
          appRows[where.id] = { ...appRows[where.id], ...data };
          return appRows[where.id];
        }),
        count: jest.fn(async ({ where }: any) =>
          Object.values(appRows).filter(
            (a) =>
              a.jobId === where.jobId && a.currentStage === where.currentStage,
          ).length,
        ),
      },
      applicationStatusHistory: {
        create: jest.fn().mockResolvedValue({ id: 'app-hist-1' }),
      },
      jobPosting: {
        findUnique: jest.fn(async () => ({ ...jobRow })),
        update: jest.fn(async ({ data }: any) => {
          jobRow = { ...jobRow, ...data };
          return { ...jobRow };
        }),
      },
      $transaction: jest.fn(async (cb: (tx: any) => any) => {
        const snap = cloneAll();
        try {
          return await cb(prisma);
        } catch (err) {
          restoreAll(snap);
          throw err;
        }
      }),
    };

    const notifications: any = {
      createNotification: jest.fn().mockResolvedValue({}),
    };
    const emailService: any = {
      isConfigured: jest.fn().mockReturnValue(true),
    };
    const objectBucketStore = new Map<string, Buffer>();
    const supabaseStorage: any = {
      isConfigured: jest.fn().mockReturnValue(true),
      uploadObject: jest.fn(async ({ bucket, objectPath, buffer, mimeType }: any) => {
        objectBucketStore.set(`${bucket}:${objectPath}`, Buffer.from(buffer));
        return { bucket, objectPath, mimeType, size: buffer.length };
      }),
      downloadObject: jest.fn(async (bucket: string, objectPath: string) => {
        return objectBucketStore.get(`${bucket}:${objectPath}`) ?? null;
      }),
    };

    const access = {
      getContractDraftSource: jest.fn(),
      getContractActorAccess: jest.fn(async (userId: string) => ({
        isCandidate: userId === 'cand-user-1',
        isRecruiter: userId === 'rec-user-1',
        isEmployerSigner: userId === 'rec-user-1',
        isAdmin: userId === 'admin-1',
      })),
    };
    const service = new ContractsService(
      prisma,
      access as any,
      notifications,
      emailService,
      supabaseStorage,
      verification,
    );

    otpRow.verificationKey = JSON.stringify([service['signingTermsKey'](contractRow as any), undefined]);

    return {
      service,
      access,
      prisma,
      supabaseStorage,
      objectBucketStore,
      queryRawCalls,
      getState: () => ({ contractRow, otpRow, appRows, jobRow }),
      mutateOtp: (patch: Partial<typeof otpRow>) => { otpRow = { ...otpRow, ...patch }; },
      mutateContract: (patch: Partial<typeof baseContract>) => {
        contractRow = { ...contractRow, ...patch };
      },
      seedExtraHired: (id: string) => {
        appRows[id] = {
          id,
          jobId: 'job-1',
          currentStage: ApplicationStage.HIRED,
          job: { ...jobRow },
        };
      },
    };
  }

  describe('createContract', () => {
    const offer = {
      id: 'offer-1', version: '2026-11-16T10:00:00.000Z', salary: '20000000',
      salaryPeriod: 'MONTHLY', currency: 'VND', startDate: '2026-12-01T00:00:00.000Z',
    };

    function setupDraft() {
      const harness = buildServiceHarness();
      harness.access.getContractDraftSource.mockResolvedValue({
        applicationId: 'app-1', jobTitle: 'Engineer', offer, parties: { candidateUserId: 'candidate-1' },
      });
      harness.prisma.contract.findUnique.mockResolvedValue(null);
      harness.prisma.contract.create = jest.fn().mockResolvedValue({ id: 'contract-1' });
      return harness;
    }

    it('creates the draft from the live Recruitment source independently of event delivery', async () => {
      const { service, access, prisma } = setupDraft();
      await expect(service.createContract('rec-user-1', { applicationId: 'app-1' })).resolves.toEqual({ id: 'contract-1' });
      expect(access.getContractDraftSource).toHaveBeenCalledWith('rec-user-1', 'app-1');
      expect(prisma.contract.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ applicationId: 'app-1', offerId: 'offer-1' }),
      }));
      expect(prisma.contractHistory.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ snapshot: expect.objectContaining({ offerSource: offer }) }),
      }));
    });

    it('maps a competing draft insert to a conflict without writing another history entry', async () => {
      const { service, prisma } = setupDraft();
      prisma.contract.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('Duplicate', {
        code: 'P2002', clientVersion: 'test', meta: { target: ['application_id'] },
      }));
      await expect(service.createContract('rec-user-1', { applicationId: 'app-1' })).rejects.toThrow(ConflictException);
      expect(prisma.contractHistory.create).not.toHaveBeenCalled();
    });
  });

  it('hides a draft from the candidate on both contract routes', async () => {
    const { service, mutateContract } = buildServiceHarness();
    mutateContract({ status: ContractStatus.DRAFT });
    await expect(service.getContractById('cand-user-1', 'contract-1')).rejects.toThrow(NotFoundException);
    await expect(service.getContractByApplication('cand-user-1', 'app-1')).resolves.toEqual({ contract: null });
  });

  it('returns allowedActions from the contract-by-id and my-contracts routes', async () => {
    const { service, prisma, mutateContract } = buildServiceHarness();
    mutateContract({ status: ContractStatus.PENDING_REVIEW });
    const byId = await service.getContractById('cand-user-1', 'contract-1');
    expect(byId.contract.allowedActions).toEqual({
      edit: false, review: true, signOtp: false, submitScan: false,
    });

    const own = (await prisma.contract.findUnique({ where: { id: 'contract-1' } })) as any;
    prisma.candidateProfile = { findUnique: jest.fn().mockResolvedValue({ id: own.application.candidateId ?? 'cand-1' }) } as any;
    prisma.contract.findMany = jest.fn().mockResolvedValue([{ ...own, warrantyClaim: null, histories: own.histories ?? [] }]);
    const [mine] = await service.getMyContracts('cand-user-1');
    expect(mine.allowedActions).toMatchObject({ review: true, edit: false });
  });

  it('lets HR colleagues open the contract but denies OTP and signing', async () => {
    const { service, access, prisma } = buildServiceHarness();
    access.getContractActorAccess.mockResolvedValue({
      isRecruiter: true, isEmployerSigner: false, isCandidate: false, isAdmin: false,
    });
    await expect(service.getContractById('hr-2', 'contract-1')).resolves.toMatchObject({ isRecruiter: true });
    await expect(service.requestContractOtp('hr-2', 'contract-1')).rejects.toThrow(ForbiddenException);
    await expect(service.eSignContract(
      'hr-2', 'contract-1', { signatureDataUrl: 'signature', otpCode: '123456' },
      { ip: '127.0.0.1', userAgent: 'test' },
    )).rejects.toThrow(ForbiddenException);
    expect(prisma.contractSigningOtp.findFirst).not.toHaveBeenCalled();
  });

  it('does not assign an employer SmartCA role to an HR colleague', async () => {
    const { service, access } = buildServiceHarness(undefined, ContractSigningMethod.SMARTCA);
    access.getContractActorAccess.mockResolvedValue({
      isRecruiter: true, isEmployerSigner: false, isCandidate: false, isAdmin: false,
    });
    await expect(service.smartCaContext('hr-2', 'contract-1')).resolves.toMatchObject({ side: null });
    await expect(service.smartCaSigningContext('hr-2', 'contract-1')).rejects.toThrow(ForbiddenException);
  });

  it('freezes the sent document, keeps its version during approval and reads frozen party names', async () => {
    const { service, prisma, mutateContract } = buildServiceHarness();
    mutateContract({ status: ContractStatus.DRAFT });
    prisma.contractRevision.create.mockImplementation(async ({ data }: any) => {
      const revision = { ...data, id: 'revision-1', approvedAt: null };
      prisma.contractRevision.findFirst.mockResolvedValue(revision);
      return revision;
    });

    await service.sendContract('rec-user-1', 'contract-1', 1);
    const changedApplication = {
      ...baseContract.application,
      candidate: { ...baseContract.application.candidate, fullName: 'Tên cập nhật' },
    };
    mutateContract({ application: changedApplication });

    const result = await service.getContractById('cand-user-1', 'contract-1');
    expect(result.contract).toMatchObject({
      documentRevisionId: 'revision-1',
      documentVersion: 1,
      application: { candidate: { fullName: baseContract.application.candidate.fullName } },
    });
    await service.approveContract('cand-user-1', 'contract-1', 1);
    expect(prisma.contractRevision.update).toHaveBeenCalledWith({
      where: { id: 'revision-1' }, data: { approvedAt: expect.any(Date) },
    });
  });

  it('rejects a dispute link to a contract from a different application even when the actor can view it', async () => {
    const { service } = buildServiceHarness();
    await expect(service.validateDisputeContractLink('cand-user-1', 'other-app', 'contract-1'))
      .rejects.toThrow(NotFoundException);
  });

  describe('admin lists', () => {
    it('filters contract summaries before paging and counts the full filtered set', async () => {
      const { service, prisma } = buildServiceHarness();
      prisma.contract.count = jest.fn().mockResolvedValue(23);
      prisma.contract.findMany = jest.fn().mockResolvedValue([{ id: 'contract-21' }]);
      prisma.contract.groupBy = jest.fn().mockResolvedValue([{
        signingMethod: ContractSigningMethod.ELECTRONIC, status: ContractStatus.SIGNED, _count: { _all: 23 },
      }]);

      const result = await service.getAdminContracts({
        search: ' example.test ', page: 2, limit: 20,
        signingMethod: ContractSigningMethod.ELECTRONIC, status: ContractStatus.SIGNED,
        dateFrom: '2026-11-16', dateTo: '2026-11-16',
      });

      const query = prisma.contract.findMany.mock.calls[0][0];
      expect(query).toMatchObject({
        skip: 20, take: 20, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        where: {
          signingMethod: ContractSigningMethod.ELECTRONIC,
          status: ContractStatus.SIGNED,
          createdAt: { gte: new Date('2026-11-15T17:00:00Z'), lt: new Date('2026-11-16T17:00:00Z') },
        },
      });
      expect(query.where.OR).toEqual(expect.arrayContaining([
        { adminCandidateName: { contains: 'example.test', mode: 'insensitive' } },
        { adminCandidateEmail: { contains: 'example.test', mode: 'insensitive' } },
        { adminCompanyName: { contains: 'example.test', mode: 'insensitive' } },
      ]));
      expect(JSON.stringify(query)).not.toContain('application');
      expect(query.select).not.toHaveProperty('auditCertificate');
      expect(prisma.contract.count).toHaveBeenCalledWith({ where: query.where });
      expect(prisma.contract.groupBy).toHaveBeenCalledWith(expect.objectContaining({ where: query.where }));
      expect(result).toMatchObject({ total: 23, totalPages: 2, metrics: { electronicCount: 23, signedCount: 23 } });
    });

    it('rejects invalid and reversed dates before querying the database', async () => {
      const { service, prisma } = buildServiceHarness();
      await expect(service.getAdminContracts({ dateFrom: '2026-02-30' })).rejects.toThrow(BadRequestException);
      await expect(service.getAdminWarrantyClaims({
        dateFrom: '2026-11-17', dateTo: '2026-11-16',
      })).rejects.toThrow(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('lists warranty cases using only claim and contract summary fields', async () => {
      const { service, prisma } = buildServiceHarness();
      prisma.warrantyClaim = {
        findMany: jest.fn().mockResolvedValue([{
          id: 'claim-1', recruiterUserId: 'hr-1', adminRecruiterName: 'Original HR',
          adminRecruiterEmail: 'hr@example.test',
          contract: { contractNumber: 'HDLD-1', jobTitle: 'Engineer', adminCandidateName: 'Original candidate', adminCompanyName: 'Original company' },
        }]),
        count: jest.fn().mockResolvedValueOnce(21).mockResolvedValue(0),
      };
      const result = await service.getAdminWarrantyClaims({ search: 'original', page: 2, limit: 20 });
      const query = prisma.warrantyClaim.findMany.mock.calls[0][0];
      expect(query).toMatchObject({ skip: 20, take: 20, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
      expect(query.select).not.toHaveProperty('recruiterUser');
      expect(query.select).not.toHaveProperty('company');
      expect(JSON.stringify(query)).not.toContain('application');
      expect(prisma.warrantyClaim.count).toHaveBeenNthCalledWith(1, { where: query.where });
      expect(result).toMatchObject({
        total: 21, totalPages: 2,
        items: [{ recruiterUser: { fullName: 'Original HR' }, contract: { candidateName: 'Original candidate' } }],
      });
    });
  });

  describe('verification required', () => {
    const original = process.env.CONTRACT_VERIFICATION_REQUIRED;
    const evidence = {
      candidateId: 'candidate-verification', candidateName: 'Ứng viên',
      companyId: 'company-verification', companyName: 'Công ty',
      signerId: 'signer-verification', signerName: 'Người ký', signerUserId: 'rec-user-1',
    };

    beforeEach(() => { process.env.CONTRACT_VERIFICATION_REQUIRED = 'true'; });
    afterEach(() => {
      if (original === undefined) delete process.env.CONTRACT_VERIFICATION_REQUIRED;
      else process.env.CONTRACT_VERIFICATION_REQUIRED = original;
    });

    it('requires evidence before issuing an OTP', async () => {
      const signingEvidence = jest.fn().mockRejectedValue(new ConflictException('Chưa xác minh'));
      const { service } = buildServiceHarness({ signingEvidence } as any);
      await expect(service.requestContractOtp('cand-user-1', 'contract-1')).rejects.toThrow('Chưa xác minh');
    });

    it('does not consume an OTP issued for obsolete verification evidence', async () => {
      const signingEvidence = jest.fn().mockResolvedValue(evidence);
      const { service, getState } = buildServiceHarness({ signingEvidence } as any);
      await expect(service.eSignContract(
        'cand-user-1', 'contract-1', { signatureDataUrl: 'signature', otpCode: '123456' },
        { ip: '127.0.0.1', userAgent: 'test' },
      )).rejects.toThrow('hồ sơ xác minh đã thay đổi');
      expect(getState().otpRow.isUsed).toBe(false);
    });

    it('completes electronic signing when both parties use the same verified terms', async () => {
      const signingEvidence = jest.fn().mockResolvedValue(evidence);
      const { service, getState, mutateOtp } = buildServiceHarness({ signingEvidence } as any);
      const termsKey = service['signingTermsKey'](getState().contractRow as any);
      const verificationKey = JSON.stringify([termsKey, evidence]);
      const dto = { signatureDataUrl: 'signature', otpCode: '123456' };
      const meta = { ip: '127.0.0.1', userAgent: 'test' };
      mutateOtp({ verificationKey });
      await service.eSignContract('cand-user-1', 'contract-1', dto, meta);
      expect(getState().contractRow.status).toBe(ContractStatus.APPROVED);
      mutateOtp({ isUsed: false, verificationKey, id: 'otp-rec-1', userId: 'rec-user-1', email: 'hr@example.com' });
      await service.eSignContract('rec-user-1', 'contract-1', dto, meta);
      expect(getState().contractRow.status).toBe(ContractStatus.SIGNED);
      expect(getState().contractRow.auditCertificate).toMatchObject({ verification: evidence, termsKey });
    });

    it('marks the contract signed only after an admin approves the current scan', async () => {
      const signingEvidence = jest.fn().mockResolvedValue(evidence);
      const { service, prisma, getState } = buildServiceHarness({ signingEvidence } as any, ContractSigningMethod.MANUAL);
      prisma.contractHistory.findUnique = jest.fn().mockResolvedValue({
        id: 'hist-1', contractId: 'contract-1', action: 'SCAN_PENDING_REVIEW', performedByUserId: 'rec-user-1',
        snapshot: {
          certificate: { sha256Hash: 'seal', manualScan: { signedPdfUrl: '/page/1' } },
          evidence, version: baseContract.version, updatedAt: baseContract.updatedAt.toISOString(),
        },
      });
      prisma.contractHistory.updateMany = jest.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
      await expect(service.reviewSignedScan('admin-1', 'hist-1', true)).resolves.toEqual({ approved: true });
      expect(getState().contractRow.status).toBe(ContractStatus.SIGNED);
      expect(prisma.contractSignedOutbox.create).toHaveBeenCalledTimes(1);
      expect(prisma.application.update).not.toHaveBeenCalled();
      await expect(service.reviewSignedScan('admin-1', 'hist-1', true)).rejects.toThrow('đã được xử lý');
      expect(prisma.contractSignedOutbox.create).toHaveBeenCalledTimes(1);
      expect(prisma.application.update).not.toHaveBeenCalled();
    });

    it('queues a stored scan without finalizing the hire', async () => {
      const signingEvidence = jest.fn().mockResolvedValue(evidence);
      const { service, prisma, getState } = buildServiceHarness({ signingEvidence } as any, ContractSigningMethod.MANUAL);
      const buffer = Buffer.from('%PDF-1.5');
      const result = await service.uploadSignedContractFiles('rec-user-1', 'contract-1', [
        { mimetype: 'application/pdf', buffer, size: buffer.length, originalname: 'contract.pdf' } as Express.Multer.File,
      ]);
      expect(result).toEqual({ pendingReview: true, reviewId: 'hist-1' });
      expect(prisma.contractHistory.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ action: 'SCAN_PENDING_REVIEW', performedByUserId: 'rec-user-1' }),
      }));
      expect(getState().contractRow.status).toBe(ContractStatus.APPROVED);
      expect(prisma.application.update).not.toHaveBeenCalled();
    });
  });

  it('rejects scan submission on the wrong method or before approval', async () => {
    const buffer = Buffer.from('%PDF-1.5');
    const file = { mimetype: 'application/pdf', buffer, size: buffer.length, originalname: 'scan.pdf' } as Express.Multer.File;
    const electronic = buildServiceHarness();
    const manual = buildServiceHarness(undefined, ContractSigningMethod.MANUAL);
    manual.mutateContract({ status: ContractStatus.DRAFT });
    for (const { service, supabaseStorage } of [electronic, manual]) {
      await expect(service.uploadSignedContractFiles('rec-user-1', 'contract-1', [file])).rejects.toThrow(ConflictException);
      expect(supabaseStorage.uploadObject).not.toHaveBeenCalled();
    }
  });

  it('rejects approval against a stale contract version', async () => {
    const { service, prisma, mutateContract } = buildServiceHarness();
    mutateContract({ status: ContractStatus.PENDING_REVIEW, version: 2 });
    await expect(service.approveContract('cand-user-1', 'contract-1', 1)).rejects.toThrow(ConflictException);
    expect(prisma.contract.update).not.toHaveBeenCalled();
    expect(prisma.contractHistory.create).not.toHaveBeenCalled();
  });

  it('returns only public signing status by lookup code and hides drafts', async () => {
    const { service, prisma, mutateContract } = buildServiceHarness();
    const code = '65fa88ea-1567-4d73-a0c9-ae04aa2bc426';
    const signedAt = new Date();
    mutateContract({ status: ContractStatus.SIGNED, candidateSignedAt: signedAt, employerSignedAt: signedAt });
    await expect(service.verifyContractPublic(code)).resolves.toEqual({
      verified: true, contractNumber: baseContract.contractNumber, status: ContractStatus.SIGNED,
      signingMethod: ContractSigningMethod.ELECTRONIC, signedAt: signedAt.toISOString(),
    });
    expect(prisma.contract.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { publicLookupCode: code } }));
    mutateContract({ status: ContractStatus.DRAFT });
    await expect(service.verifyContractPublic(baseContract.contractNumber)).resolves.toMatchObject({ verified: false });
  });

  it('rejects an admin warranty decision after another transaction has resolved it', async () => {
    const { service, prisma } = buildServiceHarness();
    prisma.warrantyClaim = {
      findUnique: jest.fn().mockResolvedValue({ status: WarrantyClaimStatus.PENDING, contract: baseContract }),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    };
    await expect(service.adminApproveWarranty('admin-1', 'claim-1', {})).rejects.toThrow(ConflictException);
    await expect(service.adminRejectWarranty('admin-2', 'claim-1', {})).rejects.toThrow(ConflictException);
    expect(prisma.contract.update).not.toHaveBeenCalled();
    expect(prisma.application.update).not.toHaveBeenCalled();
    expect(prisma.contractHistory.create).not.toHaveBeenCalled();
  });

  it('rolls back OTP consumption if contract signing transaction fails', async () => {
    const { service, prisma, getState } = buildServiceHarness();
    prisma.contractHistory.create.mockRejectedValueOnce(
      new Error('DB write failure'),
    );

    await expect(
      service.eSignContract(
        'cand-user-1',
        'contract-1',
        { otpCode: '123456', signatureDataUrl: 'data:image/png;base64,cand' },
        { ip: '127.0.0.1', userAgent: 'Jest' },
      ),
    ).rejects.toThrow('DB write failure');

    expect(getState().otpRow.isUsed).toBe(false);
  });

  it('re-reads locked contract inside transaction so partner signature committed in parallel marks SIGNED and queues the Recruitment event', async () => {
    const { service, prisma, mutateContract, getState } = buildServiceHarness();

    // Simulate employer committing their signature right after candidate's initial read
    let calls = 0;
    const origFindUnique = prisma.contract.findUnique;
    prisma.contract.findUnique = jest.fn(async (...args: any[]) => {
      calls += 1;
      if (calls === 2) {
        mutateContract({
          employerSignatureUrl: 'data:image/png;base64,emp',
          employerSignedAt: new Date(),
          employerSignerIp: '10.0.0.2',
          employerSignerUserAgent: 'Chrome',
          employerOtpVerifiedAt: new Date(),
        });
      }
      return origFindUnique(...args);
    });

    const updated = await service.eSignContract(
      'cand-user-1',
      'contract-1',
      { otpCode: '123456', signatureDataUrl: 'data:image/png;base64,cand' },
      { ip: '127.0.0.1', userAgent: 'Jest' },
    );

    expect(updated.status).toBe(ContractStatus.SIGNED);
    expect(getState().appRows['app-1'].currentStage).toBe(ApplicationStage.OFFERED);
    expect(prisma.contractSignedOutbox.create).toHaveBeenCalledWith({
      data: { contractId: 'contract-1', applicationId: 'app-1', actorId: 'cand-user-1' },
    });
  });

  it('rejects concurrent contract signing cleanly when optimistic version check fails', async () => {
    const { service, prisma } = buildServiceHarness();
    prisma.contract.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(
      service.eSignContract(
        'cand-user-1',
        'contract-1',
        { otpCode: '123456', signatureDataUrl: 'data:image/png;base64,cand' },
        { ip: '127.0.0.1', userAgent: 'Jest' },
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('rolls back the final OTP signature when recruitment rejected the application first', async () => {
    const { service, prisma, mutateContract, getState, queryRawCalls } = buildServiceHarness();
    mutateContract({
      employerSignatureUrl: 'data:image/png;base64,emp',
      employerSignedAt: new Date(),
    });
    getState().appRows['app-1'].currentStage = ApplicationStage.REJECTED;

    await expect(service.eSignContract(
      'cand-user-1',
      'contract-1',
      { otpCode: '123456', signatureDataUrl: 'data:image/png;base64,cand' },
      { ip: '127.0.0.1', userAgent: 'Jest' },
    )).rejects.toThrow('Hồ sơ phải ở giai đoạn đề nghị');

    expect(queryRawCalls[0]).toContain('FOR UPDATE OF a');
    expect(queryRawCalls[1]).toContain('FROM contracts WHERE');
    expect(getState().contractRow.status).toBe(ContractStatus.APPROVED);
    expect(getState().otpRow.isUsed).toBe(false);
    expect(prisma.contractSignedOutbox.create).not.toHaveBeenCalled();
  });

  it('stores PDF and >6MB contract scan pages in shared object storage with SHA-256 checksums and streams without local disk', async () => {
    const { service, prisma, supabaseStorage, objectBucketStore } = buildServiceHarness(undefined, ContractSigningMethod.MANUAL);
    const pdfBuf = Buffer.from('%PDF-1.4\nSigned contract page 1');
    const largeImageBuf = Buffer.alloc(7 * 1024 * 1024, 0xab);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(largeImageBuf);

    const files: any[] = [
      {
        originalname: 'signed-page-1.pdf',
        mimetype: 'application/pdf',
        size: pdfBuf.length,
        buffer: pdfBuf,
      },
      {
        originalname: 'signed-page-2.png',
        mimetype: 'image/png',
        size: largeImageBuf.length,
        buffer: largeImageBuf,
      },
    ];

    const pending = await service.uploadSignedContractFiles(
      'rec-user-1',
      'contract-1',
      files,
      'Scan ban cung',
      { ip: '127.0.0.1', userAgent: 'Jest' },
    );

    expect(supabaseStorage.uploadObject).toHaveBeenCalledTimes(2);

    expect(pending).toEqual({ pendingReview: true, reviewId: 'hist-1' });
    const review = prisma.contractHistory.create.mock.calls[0][0].data;
    prisma.contractHistory.findUnique = jest.fn().mockResolvedValue({ ...review, id: 'hist-1' });
    prisma.contractHistory.updateMany = jest.fn().mockResolvedValue({ count: 1 });
    await service.reviewSignedScan('admin-1', 'hist-1', true);
    const pages = review.snapshot.certificate.manualScan.pages;
    expect(pages).toHaveLength(2);
    expect(pages[0].objectPath).toBeTruthy();
    expect(pages[0].storageBucket).toBeTruthy();
    expect(pages[0].sha256Hash).toBe(
      crypto.createHash('sha256').update(pdfBuf).digest('hex'),
    );
    expect(pages[1].objectPath).toBeTruthy();

    const createRes = () => {
      const headers: Record<string, any> = {};
      return {
        headers,
        body: null as any,
        setHeader: jest.fn((k: string, v: any) => {
          headers[k] = v;
        }),
        send: jest.fn(function (this: any, buf: Buffer) {
          this.body = buf;
          return buf;
        }),
        sendFile: jest.fn(),
      };
    };

    const res1 = createRes();
    await service.streamScanPage('cand-user-1', 'contract-1', 1, res1 as any);
    expect(res1.body).toEqual(pdfBuf);

    const res2 = createRes();
    await service.streamScanPage('cand-user-1', 'contract-1', 2, res2 as any);
    expect(res2.body).toEqual(largeImageBuf);

    // Checksum verification rejects corrupted object payload
    const corruptedKey = `${pages[0].storageBucket}:${pages[0].objectPath}`;
    objectBucketStore.set(corruptedKey, Buffer.from('corrupted-bytes'));
    await expect(
      service.streamScanPage('cand-user-1', 'contract-1', 1, createRes() as any),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  describe('uploadCustomContractPdf (BUG-01)', () => {
    it('rejects non-PDF files and spoofed PDF magic bytes', async () => {
      const { service } = buildServiceHarness();

      // Spoofed PDF (MZ executable bytes)
      await expect(
        service.uploadCustomContractPdf('rec-user-1', {
          originalname: 'contract.pdf',
          mimetype: 'application/pdf',
          size: 8,
          buffer: Buffer.from('MZ\x90\x00evil'),
        } as Express.Multer.File),
      ).rejects.toThrow(BadRequestException);

      // Disallowed extension even with %PDF-
      await expect(
        service.uploadCustomContractPdf('rec-user-1', {
          originalname: 'contract.html',
          mimetype: 'application/pdf',
          size: 8,
          buffer: Buffer.from('%PDF-1.7'),
        } as Express.Multer.File),
      ).rejects.toThrow(BadRequestException);

      // Disallowed MIME
      await expect(
        service.uploadCustomContractPdf('rec-user-1', {
          originalname: 'contract.pdf',
          mimetype: 'image/png',
          size: 8,
          buffer: Buffer.from('%PDF-1.7'),
        } as Express.Multer.File),
      ).rejects.toThrow(BadRequestException);
    });

    it('uploads valid PDF to private Supabase bucket and returns stable /api/contracts/template-pdf URL without 7-day signed URL or /disputes/ coupling', async () => {
      const { service, supabaseStorage } = buildServiceHarness();
      supabaseStorage.createSignedDownloadUrl = jest.fn();

      const pdfBuf = Buffer.from('%PDF-1.7\nValid contract template');
      const result = await service.uploadCustomContractPdf('rec-user-1', {
        originalname: 'custom-contract.pdf',
        mimetype: 'application/pdf',
        size: pdfBuf.length,
        buffer: pdfBuf,
      } as Express.Multer.File);

      expect(supabaseStorage.uploadObject).toHaveBeenCalledWith(
        expect.objectContaining({
          bucket: 'contracts',
          mimeType: 'application/pdf',
          requirePrivateBucket: true,
        }),
      );
      expect(supabaseStorage.createSignedDownloadUrl).not.toHaveBeenCalled();
      expect(result.url).toMatch(/^\/api\/contracts\/template-pdf\/rec-user-1\/contract_tpl_.+_custom-contract\.pdf$/);
      expect(result.url).not.toContain('/disputes/');
    });

    it('falls back to local contracts/templates directory (never /disputes/) and collapses .. in filename', async () => {
      const { service, supabaseStorage } = buildServiceHarness();
      supabaseStorage.isConfigured.mockReturnValue(false);

      const origCwd = process.cwd();
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'contracts-tpl-'));
      process.chdir(tmpDir);
      try {
        const pdfBuf = Buffer.from('%PDF-1.7\nLocal fallback template');
        const res1 = await service.uploadCustomContractPdf('rec-user-1', {
          originalname: 'contract..v1.pdf',
          mimetype: 'application/pdf',
          size: pdfBuf.length,
          buffer: pdfBuf,
        } as Express.Multer.File);

        const res2 = await service.uploadCustomContractPdf('rec-user-1', {
          originalname: '..pdf',
          mimetype: 'application/pdf',
          size: pdfBuf.length,
          buffer: pdfBuf,
        } as Express.Multer.File);

        expect(res1.url).toMatch(/^\/api\/contracts\/template-pdf\/rec-user-1\/.+_contract\.v1\.pdf$/);
        expect(res1.url).not.toContain('..');
        expect(res1.url).not.toContain('/disputes/');
        expect(res2.url).toMatch(/^\/api\/contracts\/template-pdf\/rec-user-1\/.+_contract\.pdf$/);
        expect(res2.url).not.toContain('..');

        const fileName = res1.url.split('/').pop()!;
        const savedPath = path.join(tmpDir, 'uploads', 'contracts', 'templates', 'rec-user-1', fileName);
        expect(fs.existsSync(savedPath)).toBe(true);
        expect(fs.readFileSync(savedPath)).toEqual(pdfBuf);
      } finally {
        process.chdir(origCwd);
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });

  describe('streamTemplatePdf & template ownership (BUG-01)', () => {
    const uploaderId = '11111111-1111-4111-8111-111111111111';
    const otherRecruiterId = '22222222-2222-4222-8222-222222222222';
    const candidateId = '33333333-3333-4333-8333-333333333333';
    const adminId = '44444444-4444-4444-8444-444444444444';

    function makeStreamRes() {
      const headers: Record<string, any> = {};
      return {
        headers,
        body: null as any,
        setHeader: jest.fn((k: string, v: any) => {
          headers[k] = v;
        }),
        send: jest.fn(function (this: any, buf: Buffer) {
          this.body = buf;
          return buf;
        }),
      };
    }

    it('authorizes uploader (pre-save draft), ADMIN, same-company HR, and candidate on non-DRAFT/revision while blocking DRAFT candidate and unrelated recruiter', async () => {
      const { service, prisma, supabaseStorage } = buildServiceHarness();
      const pdfBuf = Buffer.from('%PDF-1.7\nTemplate bytes');
      const fileName = 'contract_tpl_123_abc_offer.pdf';
      const tplUrl = `/api/contracts/template-pdf/${uploaderId}/${fileName}`;

      supabaseStorage.downloadObject.mockResolvedValue(pdfBuf);

      prisma.user = {
        findUnique: jest.fn(async ({ where }: any) => {
          if (where.id === adminId) {
            return { userRoles: [{ role: { code: 'ADMIN' } }], recruiterProfile: null };
          }
          if (where.id === otherRecruiterId) {
            return { userRoles: [{ role: { code: 'RECRUITER' } }], recruiterProfile: { companyId: 'comp-other' } };
          }
          return { userRoles: [{ role: { code: 'CANDIDATE' } }], recruiterProfile: null };
        }),
      };
      prisma.contract.findMany = jest.fn().mockResolvedValue([]);

      // 1. Pre-save uploader -> 200
      const uploaderRes = makeStreamRes();
      await service.streamTemplatePdf(uploaderId, uploaderId, fileName, uploaderRes as any);
      expect(uploaderRes.body).toEqual(pdfBuf);
      expect(uploaderRes.headers['Cache-Control']).toBe('private, no-store');
      expect(uploaderRes.headers['X-Content-Type-Options']).toBe('nosniff');
      expect(uploaderRes.headers['Content-Type']).toBe('application/pdf');
      expect(uploaderRes.headers['Content-Disposition']).toBe(`inline; filename="${fileName}"`);

      // 2. Unrelated recruiter -> 403
      await expect(
        service.streamTemplatePdf(otherRecruiterId, uploaderId, fileName, makeStreamRes() as any),
      ).rejects.toThrow(ForbiddenException);

      // 3. Candidate when DRAFT (findMany excludes DRAFT) -> 403
      await expect(
        service.streamTemplatePdf(candidateId, uploaderId, fileName, makeStreamRes() as any),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.contract.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: expect.arrayContaining([
              expect.objectContaining({
                status: { not: ContractStatus.DRAFT },
                application: { candidate: { userId: candidateId } },
              }),
            ]),
          }),
        }),
      );

      // 4. Candidate via ContractRevision.document.contractPdfUrl -> 200
      prisma.contract.findMany = jest.fn().mockResolvedValue([
        {
          contractPdfUrl: null,
          revisions: [{ document: { contractPdfUrl: tplUrl } }],
        },
      ]);
      const candRes = makeStreamRes();
      await service.streamTemplatePdf(candidateId, uploaderId, fileName, candRes as any);
      expect(candRes.body).toEqual(pdfBuf);

      // 5. Same-company HR colleague -> 200
      prisma.user.findUnique = jest.fn().mockResolvedValue({
        userRoles: [{ role: { code: 'RECRUITER' } }],
        recruiterProfile: { companyId: 'comp-1' },
      });
      prisma.contract.findMany = jest.fn().mockResolvedValue([
        { contractPdfUrl: tplUrl, revisions: [] },
      ]);
      const colleagueRes = makeStreamRes();
      await service.streamTemplatePdf(otherRecruiterId, uploaderId, fileName, colleagueRes as any);
      expect(colleagueRes.body).toEqual(pdfBuf);

      // 6. Admin -> 200
      prisma.user.findUnique = jest.fn().mockResolvedValue({
        userRoles: [{ role: { code: 'ADMIN' } }],
        recruiterProfile: null,
      });
      const adminRes = makeStreamRes();
      await service.streamTemplatePdf(adminId, uploaderId, fileName, adminRes as any);
      expect(adminRes.body).toEqual(pdfBuf);
    });

    it('rejects path traversal / invalid params (400) and missing files (404), and streams local disk fallback when Supabase is unconfigured', async () => {
      const { service, prisma, supabaseStorage } = buildServiceHarness();
      prisma.user = {
        findUnique: jest.fn().mockResolvedValue({ userRoles: [], recruiterProfile: null }),
      };

      await expect(
        service.streamTemplatePdf(uploaderId, 'not-a-uuid', 'contract.pdf', makeStreamRes() as any),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.streamTemplatePdf(uploaderId, uploaderId, '../secret.pdf', makeStreamRes() as any),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.streamTemplatePdf(uploaderId, uploaderId, 'evil.html', makeStreamRes() as any),
      ).rejects.toThrow(BadRequestException);

      supabaseStorage.isConfigured.mockReturnValue(false);

      const origCwd = process.cwd();
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'contracts-stream-'));
      process.chdir(tmpDir);
      try {
        await expect(
          service.streamTemplatePdf(uploaderId, uploaderId, 'missing.pdf', makeStreamRes() as any),
        ).rejects.toThrow(NotFoundException);

        const pdfBuf = Buffer.from('%PDF-1.7\nDisk template');
        const dir = path.join(tmpDir, 'uploads', 'contracts', 'templates', uploaderId);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'disk.pdf'), pdfBuf);

        const res = makeStreamRes();
        await service.streamTemplatePdf(uploaderId, uploaderId, 'disk.pdf', res as any);
        expect(res.body).toEqual(pdfBuf);
      } finally {
        process.chdir(origCwd);
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('blocks cross-recruiter template PDF URL hijacking in createContract and updateContract', async () => {
      const { service, access, prisma, mutateContract } = buildServiceHarness();
      access.getContractDraftSource.mockResolvedValue({
        applicationId: 'app-1',
        jobTitle: 'Backend Engineer',
        offer: { id: 'offer-1', salary: 20000000, salaryPeriod: 'MONTHLY', currency: 'VND', startDate: new Date() },
        adminSummary: {},
        parties: {},
      });
      prisma.contract.findUnique.mockResolvedValueOnce(null);

      await expect(
        service.createContract(uploaderId, {
          applicationId: 'app-1',
          contractPdfUrl: `/api/contracts/template-pdf/${otherRecruiterId}/stolen.pdf`,
        } as any),
      ).rejects.toThrow(ForbiddenException);

      mutateContract({ status: ContractStatus.DRAFT });
      access.getContractActorAccess.mockResolvedValue({
        isCandidate: false,
        isRecruiter: true,
        isEmployerSigner: true,
        isAdmin: false,
      });

      await expect(
        service.updateContract(uploaderId, 'contract-1', {
          expectedVersion: 1,
          contractPdfUrl: `/api/contracts/template-pdf/${otherRecruiterId}/stolen.pdf`,
        } as any),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('uploadSignedContractFiles magic-byte & MIME validation (BUG-01)', () => {
    it('rejects spoofed magic bytes and mismatched extensions for PNG, JPEG, WEBP, and PDF', async () => {
      const { service, supabaseStorage } = buildServiceHarness(undefined, ContractSigningMethod.MANUAL);

      const spoofedCases: Array<Partial<Express.Multer.File>> = [
        {
          originalname: 'spoof.png',
          mimetype: 'image/png',
          size: 20,
          buffer: Buffer.from('<html>evil</html>'),
        },
        {
          originalname: 'spoof.jpg',
          mimetype: 'image/jpeg',
          size: 8,
          buffer: Buffer.from('MZ\x90\x00evil'),
        },
        {
          originalname: 'spoof.webp',
          mimetype: 'image/webp',
          size: 16,
          buffer: Buffer.from('RIFF1234NOTWEBP!'),
        },
        {
          originalname: 'spoof.pdf',
          mimetype: 'application/pdf',
          size: 16,
          buffer: Buffer.from('<script>1</script>'),
        },
        {
          originalname: 'mismatch.html',
          mimetype: 'image/png',
          size: 8,
          buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        },
      ];

      for (const file of spoofedCases) {
        await expect(
          service.uploadSignedContractFiles('rec-user-1', 'contract-1', [file as Express.Multer.File]),
        ).rejects.toThrow(BadRequestException);
      }
      expect(supabaseStorage.uploadObject).not.toHaveBeenCalled();
    });
  });
});
