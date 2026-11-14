/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { ApplicationsConsumer } from './applications.consumer';

describe('ApplicationsConsumer experience-level persistence', () => {
  it('persists a validated level assessment and skill sources with the AI result', async () => {
    const tx = {
      aiMatchingResult: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn().mockResolvedValue({ id: 'result-1' }),
      },
      application: {
        update: jest
          .fn()
          .mockResolvedValue({ id: 'application-1', evaluationAttempts: 1 }),
        findUnique: jest.fn().mockResolvedValue({
          candidate: { userId: 'cand-user-1', fullName: 'Nguyen Van A' },
          job: {
            title: 'Backend Engineer',
            recruiter: { userId: 'rec-user-1' },
          },
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      applicationStatusHistory: {
        create: jest.fn().mockResolvedValue({ id: 'history-1' }),
      },
    };
    const prisma = {
      $transaction: jest.fn(
        async (callback: (client: typeof tx) => Promise<void>) => callback(tx),
      ),
    };
    const evaluationService = { markForRetry: jest.fn() };
    const consumer = new ApplicationsConsumer(
      prisma as never,
      { subscribe: jest.fn() } as never,
      evaluationService as never,
    );

    await consumer.handleMessage({
      applicationId: 'application-1',
      status: 'COMPLETED',
      result: {
        overall_score: 81.4,
        match_level: 'HIGH',
        skills_score: 85,
        experience_score: 80.5,
        education_score: 70,
        other_score: 80,
        strengths: [],
        gaps: [],
        matched_skills: [{ name: 'GitHub', source: 'Suy luận từ dự án: Zolo', transfer_credit: 0.75, requires_interview_verification: true }],
        missing_skills: [{ name: 'Dart', source: null }],
        missing_required_skills: [],
        evidence: [{
          skillName: 'GitHub',
          source: 'Suy luận từ dự án: Zolo',
          evidenceText: 'Project context',
          requires_interview_verification: true,
        }],
        confidence_score: 0.9,
        evidence_confidence: 0.8,
        domain_compatibility: 0.95,
        mandatory_ratio: 0.7,
        base_score: 81.4,
        mandatory_score_cap: 74,
        mandatory_score_floor: null,
        score_adjustment: -7.4,
        late_interaction_score: 83.2,
        late_interaction_alignments: [{ requirement: 'NestJS', evidence: 'Built NestJS API', similarity: 0.83 }],
        inflation_flag_details: [{ type: 'executive_scope', severity: 'WARNING', message: 'Check scope' }],
        score_breakdown: {
          skills: {
            earned_points: 31,
            base_points: 34,
            adjustment_points: -3,
            max_points: 40,
            weight_pct: 40,
            normalized_score: 85,
          },
          experience: {
            earned_points: 22,
            max_points: 30,
            weight_pct: 30,
            normalized_score: 80.5,
          },
          education: {
            earned_points: 10,
            max_points: 15,
            weight_pct: 15,
            normalized_score: 70,
          },
          other: {
            earned_points: 11,
            max_points: 15,
            weight_pct: 15,
            normalized_score: 80,
          },
        },
        pillar_explanations: {
          skills: {
            earned_points: 31,
            max_points: 40,
            plus_reasons: [],
            minus_reasons: [],
            summary: 'Skills',
          },
          experience: {
            earned_points: 22,
            max_points: 30,
            plus_reasons: [],
            minus_reasons: [],
            summary: 'Experience',
          },
          education: {
            earned_points: 10,
            max_points: 15,
            plus_reasons: [],
            minus_reasons: [],
            summary: 'Education',
          },
          other: {
            earned_points: 11,
            max_points: 15,
            plus_reasons: [],
            minus_reasons: [],
            summary: 'Other',
          },
        },
        summary: 'Strong match',
        experience_assessment: {
          candidate_level: 'JUNIOR',
          required_level: 'MIDDLE',
          total_experience_years: 2.4,
          duration_score: 80,
          relevance_score: 90,
          level_fit_score: 70,
          level_gap: 1,
          level_eligible: false,
          level_confidence: 0.9,
          level_requirement_mode: 'ADVISORY',
          recommendation: 'ADVISORY_LEVEL_GAP',
          evidence: ['2.4 năm kinh nghiệm không trùng thời gian'],
          reason_codes: ['YEARS_BASELINE', 'RECENT_TITLE_SIGNAL'],
        },
      },
    });

    expect(tx.aiMatchingResult.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        candidateExperienceLevel: 'JUNIOR',
        requiredExperienceLevel: 'MIDDLE',
        totalExperienceYears: 2.4,
        levelFitScore: 70,
        levelGap: 1,
        levelEligible: false,
        levelConfidence: 0.9,
        matchedSkills: [{ name: 'GitHub', isMandatory: false, source: 'Suy luận từ dự án: Zolo', transfer_credit: 0.75, requires_interview_verification: true }],
        missingSkills: [{ name: 'Dart', isMandatory: false, source: null }],
        evidence: [{ skillName: 'GitHub', source: 'Suy luận từ dự án: Zolo', evidenceText: 'Project context', requires_interview_verification: true }],
        inputSnapshot: expect.objectContaining({
          score_breakdown: expect.objectContaining({
            skills: expect.objectContaining({ earned_points: 31 }),
          }),
          pillar_explanations: expect.objectContaining({
            skills: expect.objectContaining({ summary: 'Skills' }),
          }),
          other_score: 80,
          domain_compatibility: 0.95,
          mandatory_ratio: 0.7,
          base_score: 81.4,
          mandatory_score_cap: 74,
          mandatory_score_floor: null,
          score_adjustment: -7.4,
          late_interaction_score: 83.2,
          late_interaction_alignments: [{ requirement: 'NestJS', evidence: 'Built NestJS API', similarity: 0.83 }],
          inflation_flag_details: [{ type: 'executive_scope', severity: 'WARNING', message: 'Check scope' }],
          evidence_confidence: 0.8,
        }),
        levelEvidence: {
          evidence: ['2.4 năm kinh nghiệm không trùng thời gian'],
          reasonCodes: ['YEARS_BASELINE', 'RECENT_TITLE_SIGNAL'],
          recommendation: 'ADVISORY_LEVEL_GAP',
          requirementMode: 'ADVISORY',
          durationScore: 80,
          relevanceScore: 90,
        },
        modelVersion: 'experience-level-v1',
      }),
    });
    expect(tx.application.updateMany).toHaveBeenCalledWith({
      where: { id: 'application-1', currentStage: 'RECEIVED' },
      data: { currentStage: 'SCREENING', hrDecision: 'CONSIDER' },
    });
    expect(tx.applicationStatusHistory.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        applicationId: 'application-1',
        previousStage: 'RECEIVED',
        newStage: 'SCREENING',
        changedByUserId: null,
      }),
    });
    expect(evaluationService.markForRetry).not.toHaveBeenCalled();
  });

  it('rejects an invalid assessment before starting a persistence transaction', async () => {
    const prisma = { $transaction: jest.fn() };
    const evaluationService = { markForRetry: jest.fn() };
    const consumer = new ApplicationsConsumer(
      prisma as never,
      { subscribe: jest.fn() } as never,
      evaluationService as never,
    );

    await consumer.handleMessage({
      applicationId: 'application-1',
      status: 'COMPLETED',
      result: {
        overall_score: 50,
        experience_assessment: {
          candidate_level: 'JUNIOR',
          required_level: 'MIDDLE',
          total_experience_years: 2,
          duration_score: 80,
          relevance_score: 70,
          level_fit_score: 70,
          level_gap: 1,
          level_eligible: false,
          level_confidence: 2,
          level_requirement_mode: 'ADVISORY',
          recommendation: 'ADVISORY_LEVEL_GAP',
        },
      },
    });

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(evaluationService.markForRetry).toHaveBeenCalledWith(
      'application-1',
      expect.stringContaining('level_confidence'),
    );
  });

  it('does not overwrite a stage already changed by a recruiter', async () => {
    const tx = {
      aiMatchingResult: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn().mockResolvedValue({ id: 'result-1' }),
      },
      application: {
        update: jest
          .fn()
          .mockResolvedValue({ id: 'application-1', evaluationAttempts: 1 }),
        findUnique: jest.fn().mockResolvedValue({
          candidate: { userId: 'cand-user-1', fullName: 'Nguyen Van A' },
          job: {
            title: 'Backend Engineer',
            recruiter: { userId: 'rec-user-1' },
          },
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      applicationStatusHistory: {
        create: jest.fn(),
      },
    };
    const prisma = {
      $transaction: jest.fn(
        async (callback: (client: typeof tx) => Promise<void>) => callback(tx),
      ),
    };
    const consumer = new ApplicationsConsumer(
      prisma as never,
      { subscribe: jest.fn() } as never,
      { markForRetry: jest.fn() } as never,
    );

    await consumer.handleMessage({
      applicationId: 'application-1',
      status: 'COMPLETED',
      result: { overall_score: 75 },
    });

    expect(tx.application.updateMany).toHaveBeenCalledWith({
      where: { id: 'application-1', currentStage: 'RECEIVED' },
      data: { currentStage: 'SCREENING', hrDecision: 'CONSIDER' },
    });
    expect(tx.applicationStatusHistory.create).not.toHaveBeenCalled();
  });

  it('notifies recruiter and candidate when evaluation completes', async () => {
    const tx = {
      aiMatchingResult: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn().mockResolvedValue({ id: 'result-1' }),
      },
      application: {
        update: jest
          .fn()
          .mockResolvedValue({ id: 'application-1', evaluationAttempts: 1 }),
        findUnique: jest.fn().mockResolvedValue({
          candidate: { userId: 'cand-user-1', fullName: 'Nguyen Van A' },
          job: {
            title: 'Backend Engineer',
            recruiter: { userId: 'rec-user-1' },
          },
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      applicationStatusHistory: {
        create: jest.fn().mockResolvedValue({ id: 'history-1' }),
      },
    };
    const prisma = {
      $transaction: jest.fn(
        async (callback: (client: typeof tx) => Promise<unknown>) =>
          callback(tx),
      ),
      application: {
        findUnique: jest.fn().mockResolvedValue({
          candidate: { userId: 'cand-user-1', fullName: 'Nguyen Van A' },
          job: {
            title: 'Backend Engineer',
            recruiter: { userId: 'rec-user-1' },
          },
        }),
      },
    };
    const notificationsService = {
      createNotificationOnce: jest.fn().mockResolvedValue({ id: 'notif-1' }),
    };
    const consumer = new ApplicationsConsumer(
      prisma as never,
      { subscribe: jest.fn() } as never,
      { markForRetry: jest.fn() } as never,
      notificationsService as never,
    );

    await consumer.handleMessage({
      applicationId: 'application-1',
      status: 'COMPLETED',
      result: { overall_score: 81.4 },
    });

    expect(notificationsService.createNotificationOnce).toHaveBeenCalledTimes(
      2,
    );
    expect(notificationsService.createNotificationOnce).toHaveBeenCalledWith(
      tx,
      expect.any(String),
      expect.objectContaining({
        recipientUserId: 'rec-user-1',
        type: 'MATCHING_COMPLETED',
        applicationId: 'application-1',
        title: expect.stringContaining('Nguyen Van A'),
      }),
    );
    expect(notificationsService.createNotificationOnce).toHaveBeenCalledWith(
      tx,
      expect.any(String),
      expect.objectContaining({
        recipientUserId: 'cand-user-1',
        type: 'APPLICATION_STATUS_CHANGED',
        applicationId: 'application-1',
      }),
    );
  });

  it('notifies only the recruiter when the stage was already changed', async () => {
    const tx = {
      aiMatchingResult: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn().mockResolvedValue({ id: 'result-1' }),
      },
      application: {
        update: jest
          .fn()
          .mockResolvedValue({ id: 'application-1', evaluationAttempts: 1 }),
        findUnique: jest.fn().mockResolvedValue({
          candidate: { userId: 'cand-user-1', fullName: 'Nguyen Van A' },
          job: {
            title: 'Backend Engineer',
            recruiter: { userId: 'rec-user-1' },
          },
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      applicationStatusHistory: { create: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn(
        async (callback: (client: typeof tx) => Promise<unknown>) =>
          callback(tx),
      ),
      application: {
        findUnique: jest.fn().mockResolvedValue({
          candidate: { userId: 'cand-user-1', fullName: 'Nguyen Van A' },
          job: {
            title: 'Backend Engineer',
            recruiter: { userId: 'rec-user-1' },
          },
        }),
      },
    };
    const notificationsService = {
      createNotificationOnce: jest.fn().mockResolvedValue({ id: 'notif-1' }),
    };
    const consumer = new ApplicationsConsumer(
      prisma as never,
      { subscribe: jest.fn() } as never,
      { markForRetry: jest.fn() } as never,
      notificationsService as never,
    );

    await consumer.handleMessage({
      applicationId: 'application-1',
      status: 'COMPLETED',
      result: { overall_score: 70 },
    });

    expect(notificationsService.createNotificationOnce).toHaveBeenCalledTimes(
      1,
    );
    expect(notificationsService.createNotificationOnce).toHaveBeenCalledWith(
      tx,
      expect.any(String),
      expect.objectContaining({
        recipientUserId: 'rec-user-1',
        type: 'MATCHING_COMPLETED',
      }),
    );
  });

  it('persists UNKNOWN mandatory_status (never PASS) and Decision A/B/C metadata into inputSnapshot', async () => {
    const tx = {
      aiMatchingResult: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn().mockResolvedValue({ id: 'result-unknown' }),
      },
      application: {
        update: jest
          .fn()
          .mockResolvedValue({ id: 'application-2', evaluationAttempts: 1 }),
        findUnique: jest.fn().mockResolvedValue({
          candidate: { userId: 'cand-user-2', fullName: 'Tran Thi B' },
          job: {
            title: 'Staff Nurse',
            recruiter: { userId: 'rec-user-2' },
          },
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      applicationStatusHistory: { create: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn(
        async (callback: (client: typeof tx) => Promise<unknown>) =>
          callback(tx),
      ),
    };
    const consumer = new ApplicationsConsumer(
      prisma as never,
      { subscribe: jest.fn() } as never,
      { markForRetry: jest.fn() } as never,
    );

    await consumer.handleMessage({
      applicationId: 'application-2',
      status: 'COMPLETED',
      result: {
        overall_score: 48.2,
        raw_competency_score: 64.5,
        mandatory_score_cap: 49.9,
        experience_waiver_applied: false,
        missing_data_fields: ['educations', 'work_experiences.start_date'],
      },
    });

    await consumer.handleMessage({
      applicationId: 'application-3',
      status: 'COMPLETED',
      result: {
        overall_score: 52.0,
        mandatory_status: 'UNKNOWN',
        raw_competency_score: 68.0,
        missing_data_fields: ['languages.proficiency'],
      },
    });

    expect(tx.aiMatchingResult.create).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        data: expect.objectContaining({
          applicationId: 'application-2',
          inputSnapshot: expect.objectContaining({
            mandatory_status: 'UNKNOWN',
            raw_competency_score: 64.5,
            mandatory_score_cap: 49.9,
            experience_waiver_applied: false,
            missing_data_fields: ['educations', 'work_experiences.start_date'],
          }),
        }),
      }),
    );
    expect(tx.aiMatchingResult.create).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        data: expect.objectContaining({
          applicationId: 'application-3',
          inputSnapshot: expect.objectContaining({
            mandatory_status: 'UNKNOWN',
            raw_competency_score: 68.0,
            missing_data_fields: ['languages.proficiency'],
          }),
        }),
      }),
    );
  });
});
