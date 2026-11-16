import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { AccountStatus, ApplicationStage, OfferStatus, Prisma } from '@prisma/client';
import { ApplicationAccessService } from './application-access.service';

function setup() {
  const application = {
    id: 'app-1',
    currentStage: ApplicationStage.OFFERED,
    candidate: { userId: 'candidate-1' },
    job: { title: 'Engineer', recruiter: { userId: 'hr-1', companyId: 'company-1' } },
    offer: {
      id: 'offer-1', status: OfferStatus.ACCEPTED, updatedAt: new Date('2026-11-16T11:00:00Z'),
      salary: new Prisma.Decimal(20000000), currency: 'VND', salaryPeriod: 'MONTHLY',
      startDate: new Date('2026-12-01T00:00:00Z'), workType: null, workLocation: null, benefits: null,
    },
  };
  const prisma = {
    recruiterProfile: { findUnique: jest.fn().mockResolvedValue({ id: 'hr-profile', companyId: 'company-1' }) },
    application: { findFirst: jest.fn().mockResolvedValue(application) },
  };
  return { prisma, application, service: new ApplicationAccessService(prisma as never) };
}

describe('ApplicationAccessService.getContractDraftSource', () => {
  it('checks the HR scope and returns a serializable snapshot from the accepted offer', async () => {
    const { prisma, service } = setup();
    await expect(service.getContractDraftSource('hr-1', 'app-1')).resolves.toMatchObject({
      applicationId: 'app-1',
      offer: { id: 'offer-1', salary: '20000000', version: '2026-11-16T11:00:00.000Z' },
      parties: { candidateUserId: 'candidate-1', employerUserId: 'hr-1', companyId: 'company-1' },
    });
    expect(prisma.application.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { AND: [{ job: { recruiter: { companyId: 'company-1' } } }, { id: 'app-1' }] },
    }));
  });

  it('rejects applications outside the HR scope', async () => {
    const { prisma, service } = setup();
    prisma.application.findFirst.mockResolvedValue(null);
    await expect(service.getContractDraftSource('hr-1', 'app-1')).rejects.toThrow(NotFoundException);
  });

  it('rejects both an invalid offer status and a withdrawn application', async () => {
    const { prisma, application, service } = setup();
    prisma.application.findFirst
      .mockResolvedValueOnce({ ...application, offer: { ...application.offer, status: OfferStatus.CANCELLED } })
      .mockResolvedValueOnce({ ...application, currentStage: ApplicationStage.WITHDRAWN });
    await expect(service.getContractDraftSource('hr-1', 'app-1')).rejects.toThrow(BadRequestException);
    await expect(service.getContractDraftSource('hr-1', 'app-1')).rejects.toThrow(BadRequestException);
  });
});

describe('ApplicationAccessService.getContractActorAccess', () => {
  function setupActor(status: AccountStatus = AccountStatus.ACTIVE, companyId = 'company-1') {
    const { application } = setup();
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({
        status, recruiterProfile: { companyId }, userRoles: [{ role: { code: 'RECRUITER' } }],
      }) },
      application: { findUnique: jest.fn().mockResolvedValue(application) },
    };
    return new ApplicationAccessService(prisma as never);
  }

  it('allows HR colleagues to view without giving them signing ability', async () => {
    await expect(setupActor().getContractActorAccess('hr-2', 'app-1')).resolves.toMatchObject({
      isRecruiter: true, isEmployerSigner: false,
    });
    await expect(setupActor().getContractActorAccess('hr-1', 'app-1')).resolves.toMatchObject({
      isRecruiter: true, isEmployerSigner: true,
    });
  });

  it('denies a former HR colleague and a locked designated signer', async () => {
    await expect(setupActor(AccountStatus.ACTIVE, 'another-company')
      .getContractActorAccess('hr-2', 'app-1')).rejects.toThrow(ForbiddenException);
    await expect(setupActor(AccountStatus.LOCKED)
      .getContractActorAccess('hr-1', 'app-1')).rejects.toThrow(ForbiddenException);
  });
});
