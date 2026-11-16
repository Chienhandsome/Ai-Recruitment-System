import { ServiceUnavailableException } from '@nestjs/common';
import { SmartCaPdfRejectedError } from './smartca-pdf-verifier.service';
import { sha256, SmartCaGateway } from './smartca.gateway';
import { SmartCaService } from './smartca.service';

describe('SmartCA provider contract', () => {
  afterEach(() => jest.restoreAllMocks());

  it('submits the PDF as base64 and treats provider acceptance as pending', async () => {
    const fetcher = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(
        new Response(
          JSON.stringify({ code: 0, content: { tranId: 'vnpt-1' } }),
        ),
      );
    const gateway = new SmartCaGateway();
    const pdf = Buffer.from('%PDF-synthetic');
    await expect(
      gateway.sign('test-token', 'certificate', 'correlation', pdf),
    ).resolves.toEqual({ tranId: 'vnpt-1' });
    expect(fetcher).toHaveBeenCalledWith(
      expect.stringContaining('/csc/signature/sign'),
      expect.objectContaining({ redirect: 'error', method: 'POST' }),
    );
    const body = JSON.parse(String(fetcher.mock.calls[0][1]?.body));
    expect(body).toMatchObject({
      credentialId: 'certificate',
      refTranId: 'correlation',
      datas: [{ name: 'contract.pdf', dataBase64: pdf.toString('base64') }],
    });
  });

  it('rejects an ambiguous provider result', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify({ code: 0, content: null })),
      );
    const gateway = new SmartCaGateway();
    await expect(gateway.transaction('test-token', 'vnpt-1')).rejects.toThrow(
      'SmartCA',
    );
  });
});

describe('SmartCA workflow', () => {
  const pending = {
    id: 'attempt',
    contractId: 'contract',
    userId: 'candidate',
    side: 'CANDIDATE',
    status: 'PENDING',
    termsKey: 'terms',
    tranId: 'provider',
    credentialId: 'certificate',
  };

  function harness() {
    const prisma = {
      smartCaSession: {
        updateMany: jest.fn(),
        findUnique: jest.fn().mockResolvedValue({
          tokenBox: 'sealed',
          tokenUntil: new Date(Date.now() + 10000),
        }),
      },
      smartCaAttempt: {
        findFirst: jest.fn().mockResolvedValue(pending),
        updateMany: jest.fn(),
        findUniqueOrThrow: jest.fn(),
      },
    };
    const contracts = {
      smartCaContext: jest.fn().mockResolvedValue({ termsKey: 'terms' }),
      commitSmartCaSignature: jest.fn(),
    };
    const gateway = {
      assertEnabled: jest.fn(),
      exchange: jest
        .fn()
        .mockResolvedValue({ token: 'test-token', expiresAt: new Date() }),
      seal: jest.fn().mockReturnValue('sealed'),
      unseal: jest.fn().mockReturnValue('test-token'),
      transaction: jest.fn(),
    };
    const service = new SmartCaService(
      prisma as never,
      {} as never,
      contracts as never,
      gateway as never,
      {} as never,
    );
    return { service, prisma, gateway, contracts };
  }

  it('consumes OAuth state once and stores the encrypted access token', async () => {
    const { service, prisma, gateway } = harness();
    prisma.smartCaSession.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    const state = 'A'.repeat(43);
    await service.callback('temporary-code', state);
    await expect(service.callback('temporary-code', state)).rejects.toThrow(
      'đã sử dụng',
    );
    expect(gateway.exchange).toHaveBeenCalledTimes(1);
    expect(prisma.smartCaSession.updateMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        data: expect.objectContaining({ tokenBox: 'sealed' }),
      }),
    );
  });

  it('does not record a signature when the provider reports a different transaction', async () => {
    const { service, gateway, contracts } = harness();
    gateway.transaction.mockResolvedValue({
      refTranId: 'wrong',
      tranId: pending.tranId,
      credentialId: pending.credentialId,
      tranStatus: 1,
    });
    await expect(
      service.refresh('candidate', 'contract', 'attempt'),
    ).rejects.toThrow('không khớp');
    expect(contracts.commitSmartCaSignature).not.toHaveBeenCalled();
  });

  it('makes an expired attempt retryable without recording a signature', async () => {
    const { service, prisma, gateway, contracts } = harness();
    gateway.transaction.mockResolvedValue({
      refTranId: pending.id,
      tranId: pending.tranId,
      credentialId: pending.credentialId,
      tranStatus: 4001,
    });
    prisma.smartCaAttempt.findUniqueOrThrow.mockResolvedValue({
      status: 'EXPIRED',
    });
    await expect(
      service.refresh('candidate', 'contract', 'attempt'),
    ).resolves.toEqual({ status: 'EXPIRED' });
    expect(prisma.smartCaAttempt.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'EXPIRED', activeKey: null }),
      }),
    );
    expect(contracts.commitSmartCaSignature).not.toHaveBeenCalled();
  });
  function signatureHarness() {
    const input = Buffer.from('%PDF-employer-signed');
    const output = Buffer.from('%PDF-employer-signed+cand');
    const first = {
      userId: 'hr',
      fingerprint: 'employer-cert',
      evidence: { candidateId: 'record' },
      outputPath: 'employer.pdf',
    };
    const attempt = {
      ...pending,
      fingerprint: 'candidate-cert',
      inputSha256: sha256(input),
      evidence: { candidateId: 'record' },
    };
    const success = { ...attempt, status: 'SUCCESS' };
    const update = jest.fn().mockResolvedValue({ count: 1 });
    const store = jest.fn().mockResolvedValue({});
    const verifier = { verify: jest.fn().mockResolvedValue(undefined) };
    const contracts = {
      smartCaContext: jest
        .fn()
        .mockResolvedValue({ termsKey: pending.termsKey }),
      smartCaSigningContext: jest.fn().mockResolvedValue({
        termsKey: pending.termsKey,
        evidence: attempt.evidence,
        contract: { contractPdfUrl: 'smartca:test' },
      }),
      commitSmartCaSignature: jest.fn().mockResolvedValue(undefined),
      lockApplicationForSigning: jest.fn().mockResolvedValue(undefined),
    };
    const gateway = {
      assertEnabled: jest.fn(),
      unseal: jest.fn().mockReturnValue('access'),
      transaction: jest.fn().mockResolvedValue({
        tranStatus: 1,
        tranId: pending.tranId,
        refTranId: pending.id,
        credentialId: pending.credentialId,
        documents: [{ dataSigned: output.toString('base64') }],
      }),
    };
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      smartCaBinding: { findFirst: jest.fn().mockResolvedValue({}) },
      smartCaAttempt: {
        updateMany: update,
        findUnique: jest.fn().mockResolvedValue(attempt),
      },
      contractHistory: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      smartCaAttempt: {
        findFirst: jest.fn(async ({ where }) => where.side === 'EMPLOYER' ? first : attempt),
        findUniqueOrThrow: jest.fn().mockResolvedValue(success),
        findUnique: jest.fn().mockResolvedValue(attempt),
      },
      smartCaSession: {
        findUnique: jest
          .fn()
          .mockResolvedValue({
            tokenBox: 'stored',
            tokenUntil: new Date(Date.now() + 5000),
          }),
      },
      smartCaPdf: {
        findUnique: jest.fn().mockResolvedValue({ objectPath: 'original.pdf' }),
      },
      $transaction: async (callback: (client: typeof tx) => Promise<unknown>) =>
        callback(tx),
    };
    const storage = {
      uploadObject: store,
      downloadObject: jest.fn().mockResolvedValue(input),
      removeResume: jest.fn().mockResolvedValue(undefined),
    };
    const service = new SmartCaService(
      prisma as never,
      storage as never,
      contracts as never,
      gateway as never,
      verifier as never,
    );

    return { service, prisma, tx, storage, verifier, contracts, input, output, update, attempt };
  }

  it('verifies both certificates before finalizing and ignores duplicate completion', async () => {
    const { service, storage, verifier, contracts, input, output, update } = signatureHarness();
    update.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    await service.refresh('candidate', 'contract', 'attempt');
    await service.refresh('candidate', 'contract', 'attempt');

    expect(verifier.verify).toHaveBeenCalledWith(input, output, [
      'employer-cert',
      'candidate-cert',
    ]);
    expect(contracts.commitSmartCaSignature).toHaveBeenCalledTimes(1);
    expect(storage.removeResume).toHaveBeenCalledTimes(1);
  });

  it('flags an invalid signed PDF once and keeps the signing lock', async () => {
    const { service, prisma, tx, storage, verifier, contracts, update } = signatureHarness();
    verifier.verify.mockRejectedValue(new SmartCaPdfRejectedError('PDF rejected'));
    update.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    prisma.smartCaAttempt.findUniqueOrThrow.mockResolvedValue({ status: 'NEEDS_RECONCILIATION' });

    const results = await Promise.all([
      service.refresh('candidate', 'contract', 'attempt'),
      service.refresh('candidate', 'contract', 'attempt'),
    ]);
    expect(results).toEqual([
      { status: 'NEEDS_RECONCILIATION' },
      { status: 'NEEDS_RECONCILIATION' },
    ]);
    expect(update).toHaveBeenCalledWith({
      where: { id: pending.id, status: 'PENDING' },
      data: { status: 'NEEDS_RECONCILIATION' },
    });
    expect(tx.contractHistory.create).toHaveBeenCalledTimes(1);
    expect(tx.contractHistory.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      action: 'SMARTCA_PDF_REJECTED',
      note: 'VERIFICATION_FAILED',
      snapshot: { attemptId: pending.id, tranId: pending.tranId },
    }) });
    expect(storage.uploadObject).not.toHaveBeenCalled();
    expect(contracts.commitSmartCaSignature).not.toHaveBeenCalled();
  });

  it('lets the same transaction recover from a temporary verifier outage', async () => {
    const { service, verifier, tx, contracts, update } = signatureHarness();
    verifier.verify.mockRejectedValueOnce(new ServiceUnavailableException('Verifier unavailable'));

    await expect(service.refresh('candidate', 'contract', 'attempt')).rejects.toThrow('Verifier unavailable');
    expect(update).not.toHaveBeenCalled();
    expect(tx.contractHistory.create).not.toHaveBeenCalled();
    await service.refresh('candidate', 'contract', 'attempt');
    expect(contracts.commitSmartCaSignature).toHaveBeenCalledTimes(1);
  });

  it('releases the signing lock only when the reviewed transaction is still awaiting reconciliation', async () => {
    const { service, tx, update } = signatureHarness();
    update.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });
    const note = 'VNPT confirmed that a new attempt can be opened.';

    await expect(service.closeRejectedPdf('admin', pending.id, 'other', note)).rejects.toThrow('không khớp');
    expect(tx.contractHistory.create).not.toHaveBeenCalled();
    await service.closeRejectedPdf('admin', pending.id, pending.tranId, note);
    expect(update).toHaveBeenLastCalledWith({
      where: { id: pending.id, tranId: pending.tranId, status: 'NEEDS_RECONCILIATION', activeKey: { not: null } },
      data: { status: 'FAILED', activeKey: null, completedAt: expect.any(Date) },
    });
    expect(tx.contractHistory.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      action: 'SMARTCA_PDF_REJECTION_RESOLVED',
      performedByUserId: 'admin',
      note,
    }) });
  });

  it('does not finalize a late reconciliation after the admin closes the attempt', async () => {
    const { service, prisma, update, verifier, attempt, storage, contracts } = signatureHarness();
    prisma.smartCaAttempt.findUnique.mockResolvedValue({
      ...attempt, status: 'NEEDS_RECONCILIATION',
    });
    prisma.smartCaAttempt.findUniqueOrThrow.mockResolvedValue({ status: 'FAILED' });
    let signalVerificationStarted!: () => void;
    let finishVerification!: () => void;
    const verificationStarted = new Promise<void>((resolve) => { signalVerificationStarted = resolve; });
    const verificationFinished = new Promise<void>((resolve) => { finishVerification = resolve; });
    verifier.verify.mockImplementation(async () => {
      signalVerificationStarted();
      await verificationFinished;
    });
    update.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });

    const reconciliation = service.recover(pending.id, pending.tranId);
    await verificationStarted;
    await service.closeRejectedPdf('admin', pending.id, pending.tranId, 'Confirmed with VNPT');
    finishVerification();
    await reconciliation;

    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: pending.id, status: 'NEEDS_RECONCILIATION' },
    }));
    expect(contracts.commitSmartCaSignature).not.toHaveBeenCalled();
    expect(storage.removeResume).toHaveBeenCalledTimes(1);
  });
});
