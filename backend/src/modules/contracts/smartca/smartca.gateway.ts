import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';

type Envelope<T> = { code?: number; content?: T };

export const sha256 = (value: string | Buffer) =>
  createHash('sha256').update(value).digest('hex');

@Injectable()
export class SmartCaGateway {
  get enabled() {
    return (
      process.env.SMARTCA_ENABLED === 'true' &&
      /^[a-f0-9]{64}$/i.test(process.env.SMARTCA_TOKEN_KEY ?? '') &&
      [
        'SMARTCA_CLIENT_ID',
        'SMARTCA_CLIENT_SECRET',
        'SMARTCA_REDIRECT_URI',
        'SMARTCA_PYTHON',
        'SMARTCA_TRUST_ROOTS',
      ].every((name) => Boolean(process.env[name]))
    );
  }

  assertEnabled() {
    if (!this.enabled)
      throw new ServiceUnavailableException(
        'Ký số VNPT SmartCA chưa được bật.',
      );
  }

  private get origin() {
    if (process.env.SMARTCA_ENVIRONMENT === 'production')
      return 'https://gwsca.vnpt.vn';
    // Demo only: point at the smartca-mock/ server. Never honoured in production.
    const mock = process.env.SMARTCA_MOCK_URL?.replace(/\/+$/, '');
    if (mock) {
      if (!/^https?:\/\/[^/]+$/.test(mock))
        throw new ServiceUnavailableException('SMARTCA_MOCK_URL không hợp lệ.');
      return mock;
    }
    return 'https://rmgateway.vnptit.vn';
  }

  /** True when signing goes to the local mock instead of VNPT. */
  get mock() {
    return (
      process.env.SMARTCA_ENVIRONMENT !== 'production' &&
      Boolean(process.env.SMARTCA_MOCK_URL)
    );
  }

  private required(name: string) {
    const value = process.env[name];
    if (!value)
      throw new ServiceUnavailableException('Cấu hình SmartCA chưa đầy đủ.');
    return value;
  }

  authorization(state: string) {
    return {
      url: this.origin + '/auth/authorize',
      fields: {
        client_id: this.required('SMARTCA_CLIENT_ID'),
        redirect_uri: this.required('SMARTCA_REDIRECT_URI'),
        response_type: 'code',
        scope: 'sign offline_access',
        state,
      },
    };
  }

  async exchange(code: string) {
    const data = await this.post<{
      access_token?: string;
      expires_in?: string | number;
    }>(
      '/auth/token',
      new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: this.required('SMARTCA_CLIENT_ID'),
        client_secret: this.required('SMARTCA_CLIENT_SECRET'),
        redirect_uri: this.required('SMARTCA_REDIRECT_URI'),
        code,
      }),
    );
    const seconds = Number(data.expires_in);
    if (!data.access_token || !Number.isFinite(seconds) || seconds <= 0) {
      throw new ServiceUnavailableException(
        'SmartCA trả về phiên đăng nhập không hợp lệ.',
      );
    }
    return {
      token: data.access_token,
      expiresAt: new Date(Date.now() + Math.min(seconds, 3600) * 1000),
    };
  }

  credentials(token: string) {
    return this.resource<string[]>('/csc/credentials/list', token, {});
  }

  credential(token: string, id: string) {
    return this.resource<{
      cert?: { status?: string; certificates?: string[] };
    }>(
      '/csc/credentials/info',
      token,
      {
        credentialId: id,
        // 'chain' = signer cert first, then the CA certs (logged for SMARTCA_TRUST_ROOTS).
        certificates: 'chain',
        certInfo: true,
      },
      true,
    );
  }

  sign(token: string, credentialId: string, refTranId: string, pdf: Buffer) {
    return this.resource<{ tranId?: string }>('/csc/signature/sign', token, {
      credentialId,
      refTranId,
      notifyUrl: process.env.SMARTCA_NOTIFY_URL,
      description: 'Ký hợp đồng lao động',
      datas: [{ name: 'contract.pdf', dataBase64: pdf.toString('base64') }],
    });
  }

  transaction(token: string, tranId: string) {
    return this.resource<{
      tranId: string;
      refTranId: string;
      credentialId: string;
      tranStatus: number;
      documents?: { name?: string; dataSigned?: string }[];
    }>('/csc/credentials/gettraninfo', token, { tranId });
  }

  seal(token: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(), iv);
    return Buffer.concat([
      iv,
      cipher.update(token, 'utf8'),
      cipher.final(),
      cipher.getAuthTag(),
    ]).toString('base64');
  }

  unseal(box: string) {
    const bytes = Buffer.from(box, 'base64');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.key(),
      bytes.subarray(0, 12),
    );
    decipher.setAuthTag(bytes.subarray(-16));
    return Buffer.concat([
      decipher.update(bytes.subarray(12, -16)),
      decipher.final(),
    ]).toString('utf8');
  }

  private key() {
    const hex = this.required('SMARTCA_TOKEN_KEY');
    if (!/^[a-f0-9]{64}$/i.test(hex))
      throw new ServiceUnavailableException(
        'Khóa lưu phiên SmartCA không hợp lệ.',
      );
    return Buffer.from(hex, 'hex');
  }

  private async resource<T>(
    path: string,
    token: string,
    data: object,
    allowBare = false,
  ): Promise<T> {
    const body = await this.post<Envelope<T> & T>(
      path,
      JSON.stringify(data),
      token,
    );
    if (body.code === 0 && body.content != null) return body.content;
    if (allowBare && body.code === undefined) return body;
    throw new ServiceUnavailableException('SmartCA không xác nhận yêu cầu.');
  }

  private async post<T>(
    path: string,
    body: string | URLSearchParams,
    token?: string,
  ): Promise<T> {
    try {
      const response = await fetch(this.origin + path, {
        method: 'POST',
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        headers: {
          'Content-Type':
            typeof body === 'string'
              ? 'application/json'
              : 'application/x-www-form-urlencoded',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (response.ok) return (await response.json()) as T;
    } catch {
      // Provider error bodies may contain account information.
    }
    throw new ServiceUnavailableException(
      'Không nhận được phản hồi hợp lệ từ VNPT SmartCA.',
    );
  }
}
