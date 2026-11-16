import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

export class SmartCaPdfRejectedError extends Error {}

@Injectable()
export class SmartCaPdfVerifier {
  async verify(input: Buffer, output: Buffer, fingerprints: string[]) {
    const python = process.env.SMARTCA_PYTHON;
    const roots = process.env.SMARTCA_TRUST_ROOTS;
    if (!python || !roots)
      throw new ServiceUnavailableException(
        'Chưa cấu hình xác thực PDF SmartCA.',
      );
    if (
      output.length <= input.length ||
      !output.subarray(0, input.length).equals(input)
    ) {
      throw new SmartCaPdfRejectedError(
        'SmartCA không trả về bản PDF nối tiếp đúng phiên bản.',
      );
    }
    const workspace = await mkdtemp(join(tmpdir(), 'smartca-'));
    try {
      const source = join(workspace, 'source.pdf');
      const filename = join(workspace, 'signed.pdf');
      await writeFile(source, input, { mode: 0o600 });
      await writeFile(filename, output, { mode: 0o600 });
      await promisify(execFile)(
        python,
        [
          resolve('scripts/verify-smartca-pdf.py'),
          source,
          filename,
          roots,
          ...fingerprints,
        ],
        { timeout: 20000, maxBuffer: 8192, windowsHide: true },
      );
    } catch (error) {
      if ((error as { code?: unknown }).code === 42) {
        throw new SmartCaPdfRejectedError('PDF SmartCA không đạt kiểm tra nội dung hoặc chữ ký.');
      }
      throw new ServiceUnavailableException(
        'Không xác thực được đầy đủ chữ ký trong PDF SmartCA.',
      );
    } finally {
      await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
