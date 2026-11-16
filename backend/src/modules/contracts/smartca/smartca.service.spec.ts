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
  it('verifies both certificates before finalizing and ignores duplicate completion', async () => {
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
    const update = jest
      .fn()
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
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
      smartCaAttempt: { updateMany: update },
    };
    const prisma = {
      smartCaAttempt: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(attempt)
          .mockResolvedValueOnce(first)
          .mockResolvedValueOnce(attempt)
          .mockResolvedValueOnce(first),
        findUniqueOrThrow: jest.fn().mockResolvedValue(success),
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

    await service.refresh('candidate', 'contract', 'attempt');
    await service.refresh('candidate', 'contract', 'attempt');

    expect(verifier.verify).toHaveBeenCalledWith(input, output, [
      'employer-cert',
      'candidate-cert',
    ]);
    expect(contracts.commitSmartCaSignature).toHaveBeenCalledTimes(1);
    expect(storage.removeResume).toHaveBeenCalledTimes(1);
  });
});
