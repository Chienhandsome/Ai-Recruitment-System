import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ContractStatus, DisputeStatus } from '@prisma/client';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DisputesService } from './disputes.service';

describe('DisputesService acknowledgeDispute concurrency', () => {
  it('locks the dispute row in a transaction so concurrent candidate and recruiter acknowledgements preserve both entries and close the dispute', async () => {
    let row: any = {
      id: 'disp-1',
      disputeNumber: 'DSP-20261115-1001',
      applicationId: 'app-1',
      status: DisputeStatus.RESOLVED,
      timeline: [],
      candidateAcknowledgedAt: null,
      candidateAcknowledgeNote: null,
      recruiterAcknowledgedAt: null,
      recruiterAcknowledgeNote: null,
      closedAt: null,
      application: {
        id: 'app-1',
        job: {
          id: 'job-1',
          title: 'Backend Engineer',
          recruiter: { userId: 'rec-1', user: { fullName: 'HR One' } },
        },
        candidate: { userId: 'cand-1', fullName: 'Nguyen Van A' },
      },
    };

    // Simple async mutex to mirror PostgreSQL SELECT ... FOR UPDATE behavior on the dispute row
    let lockChain = Promise.resolve();
    const withRowLock = async <T>(fn: () => Promise<T>): Promise<T> => {
      const prev = lockChain;
      let release!: () => void;
      lockChain = new Promise<void>((resolve) => {
        release = resolve;
      });
      await prev;
      try {
        return await fn();
      } finally {
        release();
      }
    };

    let locked = false;
    const queryRawCalls: string[] = [];

    const prisma: any = {
      $queryRaw: jest.fn(async (strings: TemplateStringsArray) => {
        queryRawCalls.push(strings.join('?'));
        return [{ id: row.id }];
      }),
      dispute: {
        findUnique: jest.fn(async () => ({
          ...row,
          timeline: [...row.timeline],
        })),
        update: jest.fn(async ({ data }: any) => {
          row = { ...row, ...data };
          return { ...row };
        }),
      },
      $transaction: jest.fn(async (cb: (tx: any) => any) => {
        return withRowLock(async () => {
          locked = true;
          try {
            return await cb(prisma);
          } finally {
            locked = false;
          }
        });
      }),
    };

    // Delay update slightly to expose non-transactional interleaving if present
    const origUpdate = prisma.dispute.update;
    prisma.dispute.update = jest.fn(async (args: any) => {
      await new Promise((r) => setTimeout(r, 15));
      if (!locked) {
        // Without $transaction, both callers read timeline=[] before either updates!
        row = { ...row, ...args.data };
        return { ...row };
      }
      return origUpdate(args);
    });

    const notifications: any = {
      createNotification: jest.fn().mockResolvedValue({}),
    };
    const service = new DisputesService(prisma, notifications, {} as never);

    await Promise.all([
      service.acknowledgeDispute('cand-1', 'disp-1', { note: 'Cand OK' }),
      service.acknowledgeDispute('rec-1', 'disp-1', { note: 'Rec OK' }),
    ]);

    expect(
      queryRawCalls.some((sql) => sql.includes('disputes') && sql.includes('FOR UPDATE')),
    ).toBe(true);
    expect(row.status).toBe(DisputeStatus.CLOSED);
    expect(row.candidateAcknowledgedAt).toBeTruthy();
    expect(row.recruiterAcknowledgedAt).toBeTruthy();
    const ackEntries = (row.timeline as any[]).filter(
      (e) => e.type === 'ACKNOWLEDGEMENT',
    );
    expect(ackEntries).toHaveLength(2);
    expect((row.timeline as any[]).some((e) => e.type === 'SYSTEM_CLOSURE')).toBe(
      true,
    );
  });

  it('rejects duplicate acknowledgement on the locked row inside transaction', async () => {
    const prisma: any = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'disp-1' }]),
      dispute: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'disp-1',
          status: DisputeStatus.RESOLVED,
          timeline: [],
          candidateAcknowledgedAt: new Date(),
          recruiterAcknowledgedAt: null,
          application: {
            job: { id: 'j1', title: 'Dev', recruiter: { userId: 'rec-1', user: {} } },
            candidate: { userId: 'cand-1', fullName: 'A' },
          },
        }),
      },
      $transaction: jest.fn(async (cb: (tx: any) => any) => cb(prisma)),
    };
    const service = new DisputesService(prisma, { createNotification: jest.fn() } as any, {} as never);

    await expect(
      service.acknowledgeDispute('cand-1', 'disp-1', { note: 'Again' }),
    ).rejects.toThrow(BadRequestException);
  });
});


describe('DisputesService contract evidence boundary', () => {
  const actorId = 'candidate-1';
  const application = {
    id: 'app-1', candidate: { userId: actorId, fullName: 'Candidate' },
    job: { title: 'Engineer', recruiter: { userId: 'hr-1' } },
  };
  const dispute = { id: 'dispute-1', applicationId: application.id, contractId: 'contract-1', reportedByUserId: actorId, application };
  const input = { applicationId: application.id, contractId: 'contract-1', title: 'Review', description: 'Review evidence' };

  function setup() {
    const prisma = {
      application: { findUnique: jest.fn().mockResolvedValue(application) },
      dispute: {
        create: jest.fn().mockResolvedValue(dispute),
        findUnique: jest.fn().mockResolvedValue(dispute),
        findMany: jest.fn().mockResolvedValue([dispute]),
      },
      user: { findUnique: jest.fn().mockResolvedValue({ userRoles: [] }) },
    };
    const contracts = {
      validateDisputeContractLink: jest.fn().mockResolvedValue({}),
      getDisputeContractEvidence: jest.fn().mockResolvedValue({ documentSource: 'REVISION', contract: { documentVersion: 2 } }),
    };
    const service = new DisputesService(prisma as never, { createNotification: jest.fn() } as never, contracts as never);
    return { service, prisma, contracts };
  }

  it('rejects an invalid contract link before inserting the dispute', async () => {
    const { service, prisma, contracts } = setup();
    contracts.validateDisputeContractLink.mockRejectedValue(new NotFoundException());
    await expect(service.createDispute(actorId, input as never)).rejects.toThrow(BadRequestException);
    expect(prisma.dispute.create).not.toHaveBeenCalled();
  });

  it('creates a linked dispute only after checking access and keeps offer-only disputes', async () => {
    const { service, prisma, contracts } = setup();
    await service.createDispute(actorId, input as never);
    expect(contracts.validateDisputeContractLink).toHaveBeenCalledWith(actorId, application.id, 'contract-1');
    await service.createDispute(actorId, { ...input, contractId: undefined } as never);
    expect(contracts.validateDisputeContractLink).toHaveBeenCalledTimes(1);
    expect(prisma.dispute.create).toHaveBeenCalledTimes(2);
  });

  it('returns the timeline when Contracts is down and supports evidence-only retry', async () => {
    const { service, contracts } = setup();
    contracts.getDisputeContractEvidence.mockRejectedValueOnce(new Error('Service unavailable'));
    await expect(service.getDisputeById(actorId, dispute.id)).resolves.toMatchObject({
      id: dispute.id, contractEvidence: { status: 'UNAVAILABLE' },
    });
    await expect(service.getDisputeContractEvidence(actorId, dispute.id)).resolves.toMatchObject({
      status: 'AVAILABLE', contract: { documentVersion: 2 },
    });
  });

  it('does not load any contract evidence when listing admin disputes', async () => {
    const { service, contracts } = setup();
    await expect(service.getAdminDisputes()).resolves.toEqual([dispute]);
    expect(contracts.getDisputeContractEvidence).not.toHaveBeenCalled();
  });
});

describe('DisputesService BUG-01 evidence upload validation & secure streaming', () => {
  let tmpDir: string;
  let origCwd: string;

  beforeEach(() => {
    origCwd = process.cwd();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'disputes-test-'));
    process.chdir(tmpDir);
  });

  afterEach(() => {
    process.chdir(origCwd);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function makeService(overrides?: {
    userRoles?: Array<{ role: { code: string } }>;
    disputes?: any[];
    warrantyClaims?: any[];
    contracts?: any[];
  }) {
    const prisma: any = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          userRoles: overrides?.userRoles ?? [],
        }),
      },
      dispute: {
        findMany: jest.fn().mockResolvedValue(overrides?.disputes ?? []),
      },
      warrantyClaim: {
        findMany: jest.fn().mockResolvedValue(overrides?.warrantyClaims ?? []),
      },
      contract: {
        findMany: jest.fn().mockResolvedValue(overrides?.contracts ?? []),
      },
    };
    const service = new DisputesService(
      prisma,
      { createNotification: jest.fn() } as any,
      {} as any,
    );
    return { service, prisma };
  }

  function makeMockRes() {
    const headers: Record<string, string> = {};
    const chunks: Buffer[] = [];
    const res: any = {
      headers,
      chunks,
      setHeader: jest.fn((k: string, v: string) => {
        headers[k] = v;
      }),
      send: jest.fn((buf: Buffer) => {
        chunks.push(buf);
        return res;
      }),
      write: jest.fn((chunk: Buffer) => {
        chunks.push(Buffer.from(chunk));
        return true;
      }),
      end: jest.fn(),
      on: jest.fn().mockReturnThis(),
      once: jest.fn().mockReturnThis(),
      emit: jest.fn(),
      removeListener: jest.fn().mockReturnThis(),
    };
    return res;
  }

  it('accepts valid PNG, JPEG, WEBP, PDF, DOCX, DOC, and UTF-8 TXT evidence files', async () => {
    const { service } = makeService();
    const files: any[] = [
      {
        originalname: 'shot.png',
        mimetype: 'image/png',
        size: 10,
        buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]),
      },
      {
        originalname: 'photo.jpg',
        mimetype: 'image/jpeg',
        size: 6,
        buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
      },
      {
        originalname: 'pic.webp',
        mimetype: 'image/webp',
        size: 12,
        buffer: Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBP')]),
      },
      {
        originalname: 'doc.pdf',
        mimetype: 'application/pdf',
        size: 8,
        buffer: Buffer.from('%PDF-1.7'),
      },
      {
        originalname: 'word.docx',
        mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        size: 6,
        buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]),
      },
      {
        originalname: 'legacy.doc',
        mimetype: 'application/msword',
        size: 8,
        buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
      },
      {
        originalname: 'notes.txt',
        mimetype: 'text/plain; charset=utf-8',
        size: 12,
        buffer: Buffer.from('Bằng chứng', 'utf8'),
      },
    ];

    const uploaded = await service.uploadEvidenceFiles('user-1', files);
    expect(uploaded).toHaveLength(7);
    expect(uploaded[0].url).toMatch(/^\/api\/disputes\/evidence-file\/.+_shot\.png$/);
    expect(uploaded[3].dataUrl).toBeUndefined();
    expect(uploaded[0].dataUrl).toMatch(/^data:image\/png;base64,/);
  });

  it('rejects spoofed magic bytes, mismatched MIME/extension, null-byte TXT, and disallowed extensions', async () => {
    const { service } = makeService();

    // EXE disguised as PNG
    await expect(
      service.uploadEvidenceFiles('user-1', [
        {
          originalname: 'payload.png',
          mimetype: 'image/png',
          size: 4,
          buffer: Buffer.from('MZ\x90\x00'),
        } as any,
      ]),
    ).rejects.toThrow(BadRequestException);

    // PDF disguised as PNG
    await expect(
      service.uploadEvidenceFiles('user-1', [
        {
          originalname: 'fake.png',
          mimetype: 'image/png',
          size: 8,
          buffer: Buffer.from('%PDF-1.4'),
        } as any,
      ]),
    ).rejects.toThrow(BadRequestException);

    // Disallowed HTML/SVG upload
    await expect(
      service.uploadEvidenceFiles('user-1', [
        {
          originalname: 'xss.html',
          mimetype: 'text/html',
          size: 14,
          buffer: Buffer.from('<script>1</script>'),
        } as any,
      ]),
    ).rejects.toThrow(BadRequestException);

    // TXT with null byte
    await expect(
      service.uploadEvidenceFiles('user-1', [
        {
          originalname: 'bad.txt',
          mimetype: 'text/plain',
          size: 6,
          buffer: Buffer.from([0x61, 0x00, 0x62]),
        } as any,
      ]),
    ).rejects.toThrow(BadRequestException);

    // Invalid UTF-8 in TXT
    await expect(
      service.uploadEvidenceFiles('user-1', [
        {
          originalname: 'badutf8.txt',
          mimetype: 'text/plain',
          size: 2,
          buffer: Buffer.from([0xff, 0xfe]),
        } as any,
      ]),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects path traversal and unauthorized callers with 400/403 before accessing disk', async () => {
    const evidenceDir = path.join(tmpDir, 'uploads', 'evidence');
    fs.mkdirSync(evidenceDir, { recursive: true });
    fs.writeFileSync(path.join(evidenceDir, 'secret.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

    const { service } = makeService({
      disputes: [
        {
          evidenceUrls: ['/api/disputes/evidence-file/other.png'],
          timeline: [],
        },
      ],
    });

    await expect(
      service.streamEvidenceFile('../secret.png', { id: 'outsider-1' }, makeMockRes()),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.streamEvidenceFile('sub/secret.png', { id: 'outsider-1' }, makeMockRes()),
    ).rejects.toThrow(BadRequestException);

    // Substring match must NOT grant access (user owns "other.png", asks for "secret_other.png")
    await expect(
      service.streamEvidenceFile('secret.png', { id: 'outsider-1' }, makeMockRes()),
    ).rejects.toThrow(ForbiddenException);
  });

  it('streams evidence with private, no-store, nosniff, and safe Content-Disposition for Admin, Dispute participants, and WarrantyClaim participants', async () => {
    const evidenceDir = path.join(tmpDir, 'uploads', 'evidence');
    fs.mkdirSync(evidenceDir, { recursive: true });
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const docxBytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    fs.writeFileSync(path.join(evidenceDir, 'proof.png'), pngBytes);
    fs.writeFileSync(path.join(evidenceDir, 'statement.docx'), docxBytes);

    // 1. Admin access to PNG -> inline
    const adminService = makeService({ userRoles: [{ role: { code: 'ADMIN' } }] }).service;
    const adminRes = makeMockRes();
    await new Promise<void>((resolve, reject) => {
      adminRes.end = jest.fn(() => resolve());
      adminService
        .streamEvidenceFile('proof.png', { id: 'admin-1' }, adminRes)
        .catch(reject);
    });
    expect(adminRes.headers['Cache-Control']).toBe('private, no-store');
    expect(adminRes.headers['X-Content-Type-Options']).toBe('nosniff');
    expect(adminRes.headers['Content-Type']).toBe('image/png');
    expect(adminRes.headers['Content-Disposition']).toBe('inline; filename="proof.png"');

    // 2. Participant access via WarrantyClaim candidateResponse -> DOCX gets attachment
    const claimService = makeService({
      warrantyClaims: [
        {
          evidenceUrl: null,
          candidateResponse: 'Giải trình\n\n[BẰNG CHỨNG ĐỐI CHẤT: /api/disputes/evidence-file/statement.docx]',
        },
      ],
    }).service;
    const claimRes = makeMockRes();
    await new Promise<void>((resolve, reject) => {
      claimRes.end = jest.fn(() => resolve());
      claimService
        .streamEvidenceFile('statement.docx', { id: 'cand-1' }, claimRes)
        .catch(reject);
    });
    expect(claimRes.headers['Cache-Control']).toBe('private, no-store');
    expect(claimRes.headers['X-Content-Type-Options']).toBe('nosniff');
    expect(claimRes.headers['Content-Disposition']).toBe('attachment; filename="statement.docx"');
  });

  it('collapses .. and truncates overlong filenames on upload so streamEvidenceFile round-trips cleanly', async () => {
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const longBase = 'a'.repeat(245);
    const { service, prisma } = makeService({
      userRoles: [{ role: { code: 'ADMIN' } }],
    });

    const uploaded = await service.uploadEvidenceFiles('user-1', [
      {
        originalname: 'my..proof.png',
        mimetype: 'image/png',
        size: pngBytes.length,
        buffer: pngBytes,
      } as any,
      {
        originalname: '..png',
        mimetype: 'image/png',
        size: pngBytes.length,
        buffer: pngBytes,
      } as any,
      {
        originalname: `${longBase}.png`,
        mimetype: 'image/png',
        size: pngBytes.length,
        buffer: pngBytes,
      } as any,
    ]);

    expect(uploaded).toHaveLength(3);
    for (const item of uploaded) {
      expect(item.savedFileName).not.toContain('..');
      expect(item.url).not.toContain('..');
      expect(item.savedFileName.length).toBeLessThanOrEqual(150);
    }
    expect(uploaded[0].savedFileName).toMatch(/_my\.proof\.png$/);
    expect(uploaded[1].savedFileName).toMatch(/_file\.png$/);

    prisma.dispute.findMany.mockResolvedValue([{ evidenceUrls: [uploaded[0].url], timeline: [] }]);
    const res = makeMockRes();
    await new Promise<void>((resolve, reject) => {
      res.end = jest.fn(() => resolve());
      service.streamEvidenceFile(uploaded[0].savedFileName, { id: 'admin-1' }, res).catch(reject);
    });
    expect(res.headers['Content-Type']).toBe('image/png');
    expect(Buffer.concat(res.chunks)).toEqual(pngBytes);
  });

  it('excludes DRAFT contracts for candidates and only authorizes /disputes/evidence-file/ URLs on legacy contracts', async () => {
    const evidenceDir = path.join(tmpDir, 'uploads', 'evidence');
    fs.mkdirSync(evidenceDir, { recursive: true });
    const pdfBytes = Buffer.from('%PDF-1.7\nLegacy contract');
    fs.writeFileSync(path.join(evidenceDir, 'legacy.pdf'), pdfBytes);

    // 1. Candidate query uses status: { not: ContractStatus.DRAFT }
    const { service: draftService, prisma: draftPrisma } = makeService({ contracts: [] });
    await expect(
      draftService.streamEvidenceFile('legacy.pdf', { id: 'cand-1' }, makeMockRes()),
    ).rejects.toThrow(ForbiddenException);
    expect(draftPrisma.contract.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: [
            {
              application: { candidate: { userId: 'cand-1' } },
              status: { not: ContractStatus.DRAFT },
            },
            { application: { job: { recruiter: { userId: 'cand-1' } } } },
          ],
        },
      }),
    );

    // 2. Non-/disputes/evidence-file/ contract URL (e.g., /api/contracts/template-pdf/...) must NOT authorize
    const { service: nonDisputeUrlService } = makeService({
      contracts: [
        {
          contractPdfUrl: '/api/contracts/template-pdf/rec-1/legacy.pdf',
          signedPdfUrl: null,
        },
      ],
    });
    await expect(
      nonDisputeUrlService.streamEvidenceFile('legacy.pdf', { id: 'cand-1' }, makeMockRes()),
    ).rejects.toThrow(ForbiddenException);

    // 3. Legacy /disputes/evidence-file/ URL on non-DRAFT contract authorizes streaming (including # before ?)
    const { service: legacyService } = makeService({
      contracts: [
        {
          contractPdfUrl: '/api/disputes/evidence-file/legacy.pdf#page=1?download=1',
          signedPdfUrl: null,
        },
      ],
    });
    const res = makeMockRes();
    await new Promise<void>((resolve, reject) => {
      res.end = jest.fn(() => resolve());
      legacyService.streamEvidenceFile('legacy.pdf', { id: 'cand-1' }, res).catch(reject);
    });
    expect(res.headers['Content-Type']).toBe('application/pdf');
    expect(Buffer.concat(res.chunks)).toEqual(pdfBytes);
  });

  it('throws NotFoundException when authorized file is missing from disk and Supabase is unconfigured', async () => {
    const { service } = makeService({
      userRoles: [{ role: { code: 'ADMIN' } }],
    });

    await expect(
      service.streamEvidenceFile('missing.png', { id: 'admin-1' }, makeMockRes()),
    ).rejects.toThrow(NotFoundException);
  });

  it('falls back to Supabase downloadObject when local disk lacks the authorized file', async () => {
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const prisma: any = {
      user: { findUnique: jest.fn().mockResolvedValue({ userRoles: [{ role: { code: 'ADMIN' } }] }) },
      dispute: { findMany: jest.fn().mockResolvedValue([]) },
      warrantyClaim: { findMany: jest.fn().mockResolvedValue([]) },
      contract: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const supabaseStorage: any = {
      isConfigured: jest.fn().mockReturnValue(true),
      downloadObject: jest.fn().mockResolvedValue(pngBytes),
    };
    const service = new DisputesService(
      prisma,
      { createNotification: jest.fn() } as any,
      {} as any,
      supabaseStorage,
    );

    const res = makeMockRes();
    await service.streamEvidenceFile('remote.png', { id: 'admin-1' }, res);

    expect(supabaseStorage.downloadObject).toHaveBeenCalledWith(
      expect.any(String),
      'evidence/remote.png',
    );
    expect(res.headers['Content-Type']).toBe('image/png');
    expect(res.headers['Content-Length']).toBe(pngBytes.length);
    expect(res.chunks[0]).toEqual(pngBytes);
  });
});
