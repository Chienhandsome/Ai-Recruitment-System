import {
  Injectable,
  Logger,
  BadRequestException,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import {
  buildResumeObjectPath,
  ResumeStoragePathParams,
} from './storage-path.util';

export interface UploadResult {
  bucket: string;
  objectPath: string;
  mimeType: string;
  size: number;
}

export interface SignedUrlResult {
  signedUrl: string;
  expiresIn: number;
}

export interface RemoveResult {
  bucket: string;
  objectPath: string;
  deleted: boolean;
}

@Injectable()
export class SupabaseStorageService implements OnModuleInit {
  private readonly logger = new Logger(SupabaseStorageService.name);
  private supabaseClient: SupabaseClient | null = null;
  private readonly bucketName: string;
  private readonly defaultExpiresIn: number;
  private readonly maxFileSizeMb: number;
  private readonly verifiedBuckets = new Set<string>();

  private readonly allowedMimeTypes = [
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ];

  constructor(private readonly configService: ConfigService) {
    this.bucketName = this.configService.get<string>(
      'SUPABASE_STORAGE_BUCKET',
      'resumes',
    );
    this.defaultExpiresIn = Number(
      this.configService.get<number>('SUPABASE_SIGNED_URL_EXPIRES_IN', 300),
    );
    this.maxFileSizeMb = Number(
      this.configService.get<number>('MAX_RESUME_FILE_SIZE_MB', 5),
    );

    this.initClient();
  }

  async onModuleInit() {
    if (this.supabaseClient) {
      await this.ensureResumeBucket();
    }
  }

  private initClient() {
    const supabaseUrl = this.configService.get<string>('SUPABASE_URL');
    const secretKey =
      this.configService.get<string>('SUPABASE_SECRET_KEY') ??
      this.configService.get<string>('SUPABASE_SERVICE_ROLE_KEY');

    if (
      !supabaseUrl ||
      !secretKey ||
      supabaseUrl.includes('your-project-ref') ||
      secretKey.includes('sb_secret_xxxxxxxxx') ||
      secretKey.includes('your-service-role-key')
    ) {
      this.logger.warn(
        'Supabase Storage: SUPABASE_URL or SUPABASE_SECRET_KEY unconfigured or placeholder.',
      );
      this.supabaseClient = null;
      return;
    }

    try {
      this.supabaseClient = createClient(supabaseUrl, secretKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      });
      this.logger.log('Supabase Storage client initialized successfully.');
    } catch (error: unknown) {
      this.logger.error(
        `Failed to initialize Supabase client: ${this.getErrorMessage(error)}`,
      );
      this.supabaseClient = null;
    }
  }

  isConfigured(): boolean {
    return this.supabaseClient !== null;
  }

  async ensureResumeBucket(): Promise<boolean> {
    return this.ensurePrivateBucket(
      this.bucketName,
      this.maxFileSizeMb,
      this.allowedMimeTypes,
    );
  }

  async ensurePrivateBucket(
    bucketName: string,
    fileSizeLimitMb: number,
    allowedMimeTypes?: string[],
  ): Promise<boolean> {
    if (!this.supabaseClient) {
      this.logger.warn(
        'Cannot check/create bucket: Supabase client is not initialized.',
      );
      return false;
    }

    if (this.verifiedBuckets.has(bucketName)) {
      return true;
    }

    try {
      const { data: buckets, error: getError } =
        await this.supabaseClient.storage.listBuckets();
      if (getError) {
        this.logger.error(
          `Failed to list storage buckets: ${getError.message}`,
        );
        return false;
      }

      const existingBucket = buckets?.find((bucket) => bucket.name === bucketName);
      if (existingBucket?.public) {
        this.logger.error(`Bucket '${bucketName}' must be private.`);
        return false;
      }
      const bucketExists = Boolean(existingBucket);

      if (!bucketExists) {
        this.logger.log(
          `Bucket '${bucketName}' does not exist. Creating private bucket...`,
        );
        const { error: createError } =
          await this.supabaseClient.storage.createBucket(bucketName, {
            public: false,
            fileSizeLimit: `${fileSizeLimitMb}MB`,
            ...(allowedMimeTypes?.length ? { allowedMimeTypes } : {}),
          });

        if (createError) {
          this.logger.error(
            `Failed to create bucket '${bucketName}': ${createError.message}`,
          );
          return false;
        }

        this.logger.log(
          `Private bucket '${bucketName}' created successfully.`,
        );
      }

      this.verifiedBuckets.add(bucketName);
      return true;
    } catch (error: unknown) {
      this.logger.error(
        `Error ensuring bucket '${bucketName}' exists: ${this.getErrorMessage(error)}`,
      );
      return false;
    }
  }

  async uploadObject(params: {
    bucket: string;
    objectPath: string;
    buffer: Buffer;
    mimeType: string;
    maxFileSizeMb?: number;
    allowedMimeTypes?: string[];
    upsert?: boolean;
    requirePrivateBucket?: boolean;
  }): Promise<UploadResult> {
    if (!this.supabaseClient) {
      throw new BadRequestException(
        'Supabase storage client is not configured.',
      );
    }

    if (!params.buffer || params.buffer.length === 0) {
      throw new BadRequestException('File buffer cannot be empty.');
    }

    const maxMb = params.maxFileSizeMb ?? 15;
    const maxBytes = maxMb * 1024 * 1024;
    if (params.buffer.length > maxBytes) {
      throw new BadRequestException(
        `File size exceeds maximum allowed limit of ${maxMb} MB.`,
      );
    }

    if (
      params.allowedMimeTypes?.length &&
      !params.allowedMimeTypes.includes(params.mimeType)
    ) {
      throw new BadRequestException(
        `Invalid MIME type '${params.mimeType}'.`,
      );
    }

    const targetPath = this.sanitizeObjectPath(params.objectPath);
    const bucketReady = await this.ensurePrivateBucket(params.bucket, maxMb, params.allowedMimeTypes);
    if (!bucketReady && params.requirePrivateBucket) {
      throw new BadRequestException('Private storage bucket is unavailable.');
    }

    const { data, error } = await this.supabaseClient.storage
      .from(params.bucket)
      .upload(targetPath, params.buffer, {
        contentType: params.mimeType,
        upsert: params.upsert ?? false,
      });

    if (error) {
      this.logger.error(
        `Failed to upload object to '${params.bucket}/${targetPath}': ${error.message}`,
      );
      throw new BadRequestException(`Upload failed: ${error.message}`);
    }

    return {
      bucket: params.bucket,
      objectPath: data.path,
      mimeType: params.mimeType,
      size: params.buffer.length,
    };
  }

  async downloadObject(bucket: string, objectPath: string): Promise<Buffer | null> {
    if (!this.supabaseClient) return null;

    const sanitizedPath = this.sanitizeObjectPath(objectPath);
    try {
      const { data, error } = await this.supabaseClient.storage
        .from(bucket)
        .download(sanitizedPath);

      if (error || !data) {
        this.logger.warn(
          `Failed to download object '${bucket}/${sanitizedPath}': ${error?.message || 'empty response'}`,
        );
        return null;
      }

      const arrayBuffer = await data.arrayBuffer();
      return Buffer.from(arrayBuffer);
    } catch (error: unknown) {
      this.logger.warn(
        `Exception downloading object '${bucket}/${sanitizedPath}': ${this.getErrorMessage(error)}`,
      );
      return null;
    }
  }

  async uploadResume(
    buffer: Buffer,
    originalFileName: string,
    mimeType: string,
    customObjectPath?: string,
  ): Promise<UploadResult> {
    if (!this.supabaseClient) {
      throw new BadRequestException(
        'Supabase storage client is not configured.',
      );
    }

    if (!buffer || buffer.length === 0) {
      throw new BadRequestException('File buffer cannot be empty.');
    }

    const maxSizeBytes = this.maxFileSizeMb * 1024 * 1024;
    if (buffer.length > maxSizeBytes) {
      throw new BadRequestException(
        `File size exceeds maximum allowed limit of ${this.maxFileSizeMb} MB.`,
      );
    }

    if (!this.allowedMimeTypes.includes(mimeType)) {
      throw new BadRequestException(
        `Invalid MIME type '${mimeType}'. Only PDF and DOCX files are permitted.`,
      );
    }

    const safeFileName = this.sanitizeFileName(originalFileName);
    const fileExt = safeFileName.split('.').pop()?.toLowerCase();
    if (fileExt !== 'pdf' && fileExt !== 'docx') {
      throw new BadRequestException(
        `Invalid file extension '.${fileExt}'. Only .pdf and .docx are allowed.`,
      );
    }

    let targetPath: string;
    if (customObjectPath) {
      targetPath = this.sanitizeObjectPath(customObjectPath);
    } else {
      targetPath = `test/infrastructure/${randomUUID()}-${safeFileName}`;
    }

    const { data, error } = await this.supabaseClient.storage
      .from(this.bucketName)
      .upload(targetPath, buffer, {
        contentType: mimeType,
        upsert: false,
      });

    if (error) {
      this.logger.error(
        `Failed to upload file to '${targetPath}': ${error.message}`,
      );
      throw new BadRequestException(`Upload failed: ${error.message}`);
    }

    return {
      bucket: this.bucketName,
      objectPath: data.path,
      mimeType,
      size: buffer.length,
    };
  }

  /**
   * Upload a candidate resume using the standardized storage path convention:
   * candidates/{candidateProfileId}/resumes/{resumeId}/{filename}
   *
   * Use this method for all production resume uploads (candidate self-upload, HR upload, batch import).
   * The older `uploadResume` with customObjectPath is kept for backward compatibility and testing.
   */
  async uploadCandidateResume(
    buffer: Buffer,
    originalFileName: string,
    mimeType: string,
    pathParams: ResumeStoragePathParams,
  ): Promise<UploadResult> {
    const objectPath = buildResumeObjectPath(pathParams);
    return this.uploadResume(buffer, originalFileName, mimeType, objectPath);
  }

  async createSignedDownloadUrl(
    objectPath: string,
    expiresIn?: number,
    options?: { bucket?: string; download?: string },
  ): Promise<SignedUrlResult> {
    if (!this.supabaseClient) {
      throw new BadRequestException(
        'Supabase storage client is not configured.',
      );
    }

    const sanitizedPath = this.sanitizeObjectPath(objectPath);
    const ttl = expiresIn ?? this.defaultExpiresIn;

    const { data, error } = await this.supabaseClient.storage
      .from(options?.bucket ?? this.bucketName)
      .createSignedUrl(
        sanitizedPath,
        ttl,
        options?.download ? { download: options.download } : undefined,
      );

    if (error || !data?.signedUrl) {
      this.logger.error(
        `Failed to create signed URL for path '${sanitizedPath}': ${error?.message}`,
      );
      throw new BadRequestException(
        `Signed URL creation failed: ${error?.message || 'File not found'}`,
      );
    }

    return {
      signedUrl: data.signedUrl,
      expiresIn: ttl,
    };
  }

  async removeResume(objectPath: string, bucket = this.bucketName): Promise<RemoveResult> {
    if (!this.supabaseClient) {
      throw new BadRequestException(
        'Supabase storage client is not configured.',
      );
    }

    const sanitizedPath = this.sanitizeObjectPath(objectPath);

    const { error } = await this.supabaseClient.storage
      .from(bucket)
      .remove([sanitizedPath]);

    if (error) {
      this.logger.error(
        `Failed to remove file '${sanitizedPath}': ${error.message}`,
      );
      throw new BadRequestException(`Removal failed: ${error.message}`);
    }

    return {
      bucket,
      objectPath: sanitizedPath,
      deleted: true,
    };
  }

  async fileExists(objectPath: string): Promise<boolean> {
    if (!this.supabaseClient) return false;

    const sanitizedPath = this.sanitizeObjectPath(objectPath);
    const pathParts = sanitizedPath.split('/');
    const fileName = pathParts.pop();
    const folderPath = pathParts.join('/');

    try {
      const { data, error } = await this.supabaseClient.storage
        .from(this.bucketName)
        .list(folderPath, {
          search: fileName,
        });

      if (error || !data) return false;
      return data.some((item) => item.name === fileName);
    } catch {
      return false;
    }
  }

  async checkHealth(): Promise<{
    service: string;
    status: string;
    message?: string;
  }> {
    if (!this.supabaseClient) {
      return {
        service: 'supabase-storage',
        status: 'DOWN',
        message: 'Supabase storage credentials unconfigured or invalid',
      };
    }

    try {
      const { error } = await this.supabaseClient.storage.getBucket(
        this.bucketName,
      );
      if (error) {
        return {
          service: 'supabase-storage',
          status: 'DOWN',
          message: `Bucket '${this.bucketName}' unreachable: ${error.message}`,
        };
      }

      return {
        service: 'supabase-storage',
        status: 'UP',
      };
    } catch (error: unknown) {
      return {
        service: 'supabase-storage',
        status: 'DOWN',
        message: `Storage check failed: ${this.getErrorMessage(error)}`,
      };
    }
  }

  private sanitizeFileName(fileName: string): string {
    return fileName.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.\.+/g, '.');
  }

  private getErrorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Unknown Supabase error';
  }

  private sanitizeObjectPath(objectPath: string): string {
    if (objectPath.includes('..')) {
      throw new BadRequestException(
        'Invalid object path containing parent directory traversal.',
      );
    }
    return objectPath.replace(/^\/+/, '');
  }
}
