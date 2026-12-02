import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import {
  ApplicationStage,
  InterviewRoundStatus,
  InterviewStatus,
  InterviewType,
} from '@prisma/client';
import { InterviewsService } from './interviews.service';
import { PrismaService } from '../../database/prisma.service';
import { ApplicationAccessService } from '../applications/application-access.service';
import { NotificationsService } from '../notifications/notifications.service';

describe('InterviewsService', () => {
  let service: InterviewsService;
  let prisma: any;
  let accessService: any;

  beforeEach(async () => {
    prisma = {
      application: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      interview: {
        create: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        count: jest.fn(),
      },
      interviewRound: {
        update: jest.fn(),
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'round-1', order: 1, title: 'Vòng 1' }),
      },
      interviewProcess: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'proc-1' }),
        update: jest.fn().mockResolvedValue({ id: 'proc-1' }),
      },
      applicationStatusHistory: {
        create: jest.fn(),
      },
      $transaction: jest.fn(async (cb) => cb(prisma)),
    };

    accessService = {
      recruiterApplicationWhere: jest.fn().mockResolvedValue({}),
      candidateProfileId: jest.fn().mockResolvedValue('cand-123'),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InterviewsService,
        { provide: PrismaService, useValue: prisma },
        { provide: ApplicationAccessService, useValue: accessService },
        {
          provide: NotificationsService,
          useValue: { createNotification: jest.fn().mockResolvedValue({}) },
        },
      ],
    }).compile();

    service = module.get<InterviewsService>(InterviewsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('schedules an interview and advances application stage to INTERVIEW_SCHEDULED', () => {
      const mockApp = {
        id: 'app-1',
        currentStage: ApplicationStage.SHORTLISTED,
        job: {
          id: 'job-1',
          title: 'Senior Frontend Engineer',
          jobCode: 'JOB-001',
        },
        candidate: {
          id: 'cand-1',
          user: {
            id: 'user-1',
            fullName: 'Nguyen Van A',
            email: 'a@example.com',
            phone: '0901234567',
          },
        },
      };

      const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
      prisma.interview.findMany.mockResolvedValue([]);
      prisma.application.findFirst.mockResolvedValue(mockApp);
      prisma.interview.create.mockResolvedValue({
        id: 'int-1',
        applicationId: 'app-1',
        title: 'Phỏng vấn Vòng 1',
        type: InterviewType.TECHNICAL,
        status: InterviewStatus.SCHEDULED,
        scheduledAt: futureDate,
        durationMinutes: 60,
        locationOrLink: 'https://meet.google.com/abc-defg-hij',
        interviewerNotes: null,
        score: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      return service
        .create('recruiter-user-1', {
          applicationId: 'app-1',
          title: 'Phỏng vấn Vòng 1',
          type: InterviewType.TECHNICAL,
          scheduledAt: futureDate.toISOString(),
          durationMinutes: 60,
          locationOrLink: 'https://meet.google.com/abc-defg-hij',
        })
        .then((result) => {
          expect(result.id).toBe('int-1');
          expect(result.title).toBe('Phỏng vấn Vòng 1');
          expect(prisma.application.update).toHaveBeenCalledWith({
            where: { id: 'app-1' },
            data: {
              currentStage: ApplicationStage.INTERVIEW_SCHEDULED,
              hrDecision: 'CONSIDER',
            },
          });
          expect(prisma.applicationStatusHistory.create).toHaveBeenCalled();
        });
    });

    it('throws NotFoundException when application does not exist or recruiter is unauthorized', () => {
      prisma.application.findFirst.mockResolvedValue(null);

      return expect(
        service.create('recruiter-user-1', {
          applicationId: 'non-existent',
          title: 'Phỏng vấn',
          scheduledAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('submitFeedback', () => {
    it('refuses to score an interview the candidate has not accepted', async () => {
      prisma.interview.findFirst.mockResolvedValue({
        id: 'int-pending',
        applicationId: 'app-1',
        status: InterviewStatus.SCHEDULED,
        candidateResponse: 'PENDING',
        scheduledAt: new Date(Date.now() - 60 * 60 * 1000),
        application: {
          id: 'app-1',
          currentStage: ApplicationStage.INTERVIEW_SCHEDULED,
        },
      });

      await expect(
        service.submitFeedback('recruiter-user-1', 'int-pending', {
          score: 90,
          interviewerNotes: 'Chấm trước khi ứng viên đồng ý.',
        }),
      ).rejects.toThrow('Ứng viên chưa xác nhận tham gia');
      expect(prisma.interview.update).not.toHaveBeenCalled();
    });

    it('saves score, notes and moves application to INTERVIEWED', () => {
      const mockInterview = {
        id: 'int-1',
        applicationId: 'app-1',
        // Accepted by the candidate and already started, so it can be scored.
        status: InterviewStatus.SCHEDULED,
        candidateResponse: 'ACCEPTED',
        scheduledAt: new Date(Date.now() - 60 * 60 * 1000),
        application: {
          id: 'app-1',
          currentStage: ApplicationStage.INTERVIEW_SCHEDULED,
        },
      };

      prisma.interview.findFirst.mockResolvedValue(mockInterview);
      prisma.interview.update.mockResolvedValue({
        id: 'int-1',
        score: 85,
        interviewerNotes: 'Ứng viên đạt yêu cầu chuyên môn tốt.',
        status: InterviewStatus.COMPLETED,
      });

      return service
        .submitFeedback('recruiter-user-1', 'int-1', {
          score: 85,
          interviewerNotes: 'Ứng viên đạt yêu cầu chuyên môn tốt.',
          nextStage: ApplicationStage.INTERVIEWED,
        })
        .then((result) => {
          expect(result.score).toBe(85);
          expect(result.applicationStage).toBe(ApplicationStage.INTERVIEWED);
          expect(prisma.application.update).toHaveBeenCalledWith({
            where: { id: 'app-1' },
            data: {
              currentStage: ApplicationStage.INTERVIEWED,
              hrDecision: 'CONSIDER',
            },
          });
        });
    });

    it('stores managed-round feedback without changing the application stage', async () => {
      prisma.interview.findFirst.mockResolvedValue({
        id: 'int-2',
        applicationId: 'app-1',
        roundId: 'round-1',
        status: InterviewStatus.SCHEDULED,
        candidateResponse: 'ACCEPTED',
        scheduledAt: new Date(Date.now() - 60 * 60 * 1000),
        round: { status: 'SCHEDULED' },
        application: {
          id: 'app-1',
          currentStage: ApplicationStage.INTERVIEW_SCHEDULED,
        },
      });
      prisma.interview.update.mockResolvedValue({
        id: 'int-2',
        score: 76,
        interviewerNotes: 'Đã lưu đánh giá để HR ra quyết định vòng.',
        status: InterviewStatus.COMPLETED,
      });
      prisma.interviewRound.findUnique.mockResolvedValue({
        id: 'round-1',
        processId: 'proc-1',
        order: 1,
        process: { id: 'proc-1' },
      });

      const result = await service.submitFeedback('recruiter-user-1', 'int-2', {
        score: 76,
        interviewerNotes: 'Đã lưu đánh giá để HR ra quyết định vòng.',
        nextStage: ApplicationStage.OFFERED,
      });

      expect(result.applicationStage).toBe(
        ApplicationStage.INTERVIEW_SCHEDULED,
      );
      expect(prisma.interviewRound.update).toHaveBeenCalledWith({
        where: { id: 'round-1' },
        data: {
          status: InterviewRoundStatus.AWAITING_REVIEW,
          resultScore: 76,
        },
      });
      expect(prisma.application.update).not.toHaveBeenCalled();
    });
  });

  describe('respondToInterview', () => {
    it('updates candidate response to ACCEPTED', async () => {
      const mockInterview = {
        id: 'int-1',
        title: 'Phỏng vấn kỹ thuật',
        status: InterviewStatus.SCHEDULED,
        application: {
          id: 'app-1',
          currentStage: ApplicationStage.INTERVIEW_SCHEDULED,
          candidate: {
            id: 'cand-1',
            userId: 'cand-user-1',
            user: { fullName: 'Ứng viên A', email: 'a@example.com' },
          },
          job: {
            id: 'job-1',
            title: 'Backend Engineer',
            recruiter: { id: 'rec-1', userId: 'recruiter-user-1' },
          },
        },
      };

      prisma.interview.findUnique.mockResolvedValue(mockInterview);
      prisma.interview.update.mockResolvedValue({
        ...mockInterview,
        candidateResponse: 'ACCEPTED',
        candidateNotes: null,
        proposedSlots: null,
        score: null,
      });

      const result = await service.respondToInterview('cand-user-1', 'int-1', {
        response: 'ACCEPTED' as any,
      });

      expect(result.candidateResponse).toBe('ACCEPTED');
      expect(prisma.applicationStatusHistory.create).toHaveBeenCalled();
    });

    it('throws NotFoundException when candidate does not own the interview', async () => {
      const mockInterview = {
        id: 'int-1',
        title: 'Phỏng vấn kỹ thuật',
        status: InterviewStatus.SCHEDULED,
        application: {
          id: 'app-1',
          candidate: {
            userId: 'other-user',
          },
        },
      };

      prisma.interview.findUnique.mockResolvedValue(mockInterview);

      await expect(
        service.respondToInterview('cand-user-1', 'int-1', {
          response: 'ACCEPTED' as any,
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
