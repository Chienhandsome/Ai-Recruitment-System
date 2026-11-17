import { INestApplication } from '@nestjs/common';
import { INTERCEPTORS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { Response } from 'express';
import request from 'supertest';
import type { App } from 'supertest/types';
import { PrismaService } from '../../database/prisma.service';
import { PUBLIC_ROUTE_KEY } from '../auth/auth.constants';
import { RolesGuard, clearAllUserRoleCache } from '../auth/guards/roles.guard';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { SupabaseAuthService } from '../auth/supabase-auth.service';
import { DisputesController } from './disputes.controller';
import { DisputesService } from './disputes.service';

describe('DisputesController HTTP security & multipart filter integration (BUG-01)', () => {
  let app: INestApplication<App>;
  const mockDisputesService = {
    uploadEvidenceFiles: jest.fn((_userId: string, files: Express.Multer.File[]) =>
      Promise.resolve(
        files.map((f, index) => ({
          fileName: f.originalname,
          savedFileName: `${index}_${f.originalname}`,
          mimeType: f.mimetype,
          size: f.size,
          sha256Hash: 'hash',
          url: `/api/disputes/evidence-file/${index}_${f.originalname}`,
        })),
      ),
    ),
    streamEvidenceFile: jest.fn(
      (fileName: string, _user: { id: string }, res: Response) => {
        res.status(200).send(`streamed:${fileName}`);
        return Promise.resolve();
      },
    ),
  };

  beforeAll(async () => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          status: 'ACTIVE',
          userRoles: [{ role: { code: 'CANDIDATE' } }],
        }),
      },
    };
    const supabaseAuthService = {
      verifyAccessToken: jest.fn().mockImplementation((token: string) =>
        Promise.resolve({
          id: token === 'admin-token' ? 'admin-1' : 'cand-1',
          email: 'cand@example.com',
          fullName: 'Candidate One',
        }),
      ),
    };

    const module = await Test.createTestingModule({
      controllers: [DisputesController],
      providers: [
        { provide: DisputesService, useValue: mockDisputesService },
        { provide: PrismaService, useValue: prisma },
        { provide: SupabaseAuthService, useValue: supabaseAuthService },
        SupabaseAuthGuard,
        RolesGuard,
      ],
    }).compile();

    app = module.createNestApplication({ logger: false });
    await app.init();
  });

  beforeEach(() => {
    clearAllUserRoleCache();
    mockDisputesService.uploadEvidenceFiles.mockClear();
    mockDisputesService.streamEvidenceFile.mockClear();
  });

  afterAll(async () => {
    clearAllUserRoleCache();
    await app.close();
  });

  it('does not mark GET /disputes/evidence-file/:fileName as @Public() and attaches upload interceptor metadata', () => {
    const reflector = new Reflector();
    const streamHandler = Object.getOwnPropertyDescriptor(
      DisputesController.prototype,
      'streamEvidenceFile',
    )?.value as (...args: unknown[]) => unknown;
    const uploadHandler = Object.getOwnPropertyDescriptor(
      DisputesController.prototype,
      'uploadEvidence',
    )?.value as (...args: unknown[]) => unknown;

    const isPublic = reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE_KEY, [
      streamHandler,
      DisputesController,
    ]);
    expect(isPublic).toBeFalsy();

    const interceptors = Reflect.getMetadata(
      INTERCEPTORS_METADATA,
      uploadHandler,
    ) as unknown[] | undefined;
    expect(Array.isArray(interceptors)).toBe(true);
    expect(interceptors?.length).toBeGreaterThanOrEqual(1);
  });

  it('enforces auth guard on GET /disputes/evidence-file/:fileName (401 anonymous vs 200 authenticated)', async () => {
    await request(app.getHttpServer())
      .get('/disputes/evidence-file/proof.png')
      .expect(401);
    expect(mockDisputesService.streamEvidenceFile).not.toHaveBeenCalled();

    await request(app.getHttpServer())
      .get('/disputes/evidence-file/proof.png')
      .auth('cand-token', { type: 'bearer' })
      .expect(200)
      .expect('streamed:proof.png');

    expect(mockDisputesService.streamEvidenceFile).toHaveBeenCalledWith(
      'proof.png',
      expect.objectContaining({ id: 'cand-1' }),
      expect.any(Object),
    );
  });

  it('blocks unauthenticated POST /disputes/upload-evidence with 401', async () => {
    await request(app.getHttpServer())
      .post('/disputes/upload-evidence')
      .attach('files', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), {
        filename: 'proof.png',
        contentType: 'image/png',
      })
      .expect(401);

    expect(mockDisputesService.uploadEvidenceFiles).not.toHaveBeenCalled();
  });

  it('rejects disallowed extensions (.html, .svg) and MIME/extension mismatches via real Multer fileFilter', async () => {
    await request(app.getHttpServer())
      .post('/disputes/upload-evidence')
      .auth('cand-token', { type: 'bearer' })
      .attach('files', Buffer.from('<script>alert(1)</script>'), {
        filename: 'evil.html',
        contentType: 'text/html',
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/disputes/upload-evidence')
      .auth('cand-token', { type: 'bearer' })
      .attach('files', Buffer.from('<svg onload="alert(1)"></svg>'), {
        filename: 'xss.svg',
        contentType: 'image/svg+xml',
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/disputes/upload-evidence')
      .auth('cand-token', { type: 'bearer' })
      .attach('files', Buffer.from('<html>spoof</html>'), {
        filename: 'spoof.png',
        contentType: 'text/html',
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/disputes/upload-evidence')
      .auth('cand-token', { type: 'bearer' })
      .attach('files', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), {
        filename: 'evil.html',
        contentType: 'image/png',
      })
      .expect(400);

    expect(mockDisputesService.uploadEvidenceFiles).not.toHaveBeenCalled();
  });

  it('rejects more than 10 files (maxCount: 10) via Multer limits', async () => {
    const req = request(app.getHttpServer())
      .post('/disputes/upload-evidence')
      .auth('cand-token', { type: 'bearer' });

    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (let i = 0; i < 11; i++) {
      req.attach('files', pngHeader, {
        filename: `proof-${i}.png`,
        contentType: 'image/png',
      });
    }

    await req.expect(400);
    expect(mockDisputesService.uploadEvidenceFiles).not.toHaveBeenCalled();
  });

  it('accepts valid PNG and UTF-8 text/plain evidence uploads through real Multer fileFilter', async () => {
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    await request(app.getHttpServer())
      .post('/disputes/upload-evidence')
      .auth('cand-token', { type: 'bearer' })
      .attach('files', pngHeader, {
        filename: 'proof.png',
        contentType: 'image/png',
      })
      .expect(200);

    expect(mockDisputesService.uploadEvidenceFiles).toHaveBeenCalledWith(
      'cand-1',
      [expect.objectContaining({ originalname: 'proof.png', mimetype: 'image/png' })],
    );

    mockDisputesService.uploadEvidenceFiles.mockClear();

    await request(app.getHttpServer())
      .post('/disputes/upload-evidence')
      .auth('cand-token', { type: 'bearer' })
      .attach('files', Buffer.from('Evidence note', 'utf8'), {
        filename: 'notes.txt',
        contentType: 'text/plain; charset=utf-8',
      })
      .expect(200);

    expect(mockDisputesService.uploadEvidenceFiles).toHaveBeenCalledWith(
      'cand-1',
      [expect.objectContaining({ originalname: 'notes.txt' })],
    );
  });
});
