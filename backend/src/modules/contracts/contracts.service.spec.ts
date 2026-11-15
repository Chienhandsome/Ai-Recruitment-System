import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {
  ApplicationStage,
  ContractStatus,
  JobCloseReason,
  JobStatus,
} from '@prisma/client';
import { ContractsService } from './contracts.service';

describe('ContractsService concurrency & transaction safety', () => {
  const baseContract = {
    id: 'contract-1',
    contractNumber: 'HDLD-20261115-1001',
    applicationId: 'app-1',
    status: ContractStatus.APPROVED,
    jobTitle: 'Backend Engineer',
    salary: { toString: () => '30000000' },
    currency: 'VND',
    startDate: new Date('2026-12-01T00:00:00Z'),
    version: 1,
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

  function buildServiceHarness() {
    let contractRow = { ...baseContract };
    let otpRow = {
      id: 'otp-cand-1',
      contractId: 'contract-1',
      userId: 'cand-user-1',
      email: 'cand@example.com',
      otpCode: '123456',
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
      contractHistory: {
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

    const service = new ContractsService(
      prisma,
      {} as any,
      notifications,
      emailService,
      supabaseStorage,
    );

    return {
      service,
      prisma,
      supabaseStorage,
      objectBucketStore,
      queryRawCalls,
      getState: () => ({ contractRow, otpRow, appRows, jobRow }),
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

  it('re-reads locked contract inside transaction so partner signature committed in parallel marks SIGNED and HIRED', async () => {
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
    expect(getState().appRows['app-1'].currentStage).toBe(
      ApplicationStage.HIRED,
    );
  });

  it('locks job_postings row FOR UPDATE before counting HIRED candidates for auto-close quota', async () => {
    const { service, queryRawCalls, mutateContract, seedExtraHired, getState } =
      buildServiceHarness();
    mutateContract({
      employerSignatureUrl: 'data:image/png;base64,emp',
      employerSignedAt: new Date(),
    });
    seedExtraHired('app-0');

    await service.eSignContract(
      'cand-user-1',
      'contract-1',
      { otpCode: '123456', signatureDataUrl: 'data:image/png;base64,cand' },
      { ip: '127.0.0.1', userAgent: 'Jest' },
    );

    expect(
      queryRawCalls.some((sql) => sql.includes('job_postings') && sql.includes('FOR UPDATE')),
    ).toBe(true);
    expect(getState().jobRow.status).toBe(JobStatus.CLOSED);
    expect(getState().jobRow.closeReason).toBe(JobCloseReason.QUOTA_REACHED);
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

  it('stores PDF and >6MB contract scan pages in shared object storage with SHA-256 checksums and streams without local disk', async () => {
    const { service, supabaseStorage, objectBucketStore } = buildServiceHarness();
    const pdfBuf = Buffer.from('%PDF-1.4\nSigned contract page 1');
    const largeImageBuf = Buffer.alloc(7 * 1024 * 1024, 0xab);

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

    const localDir = path.join(process.cwd(), 'uploads', 'contracts', 'contract-1');
    const updated = await service.uploadSignedContractFiles(
      'rec-user-1',
      'contract-1',
      files,
      'Scan ban cung',
      { ip: '127.0.0.1', userAgent: 'Jest' },
    );

    expect(supabaseStorage.uploadObject).toHaveBeenCalledTimes(2);
    // Clean up local dir if unpatched implementation wrote there (simulating replica swap / redeploy)
    if (fs.existsSync(localDir)) {
      fs.rmSync(localDir, { recursive: true, force: true });
    }

    const pages = (updated.auditCertificate as any)?.manualScan?.pages;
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
});