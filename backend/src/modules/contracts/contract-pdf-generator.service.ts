import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';

export interface ContractPdfInput {
  contractNumber: string;
  publicLookupCode?: string | null;
  status: string;
  contractType: string;
  signingMethod: string;
  jobTitle: string;
  salary: number | string;
  currency?: string | null;
  startDate: Date | string;
  endDate?: Date | string | null;
  workType?: string | null;
  workLocation?: string | null;
  workingHours?: string | null;
  probationPeriodMonths?: number | null;
  probationSalaryRate?: number | null;
  benefits?: string | null;
  customTerms?: string | null;
  candidateSignedAt?: Date | string | null;
  employerSignedAt?: Date | string | null;
  pdfSha256Hash?: string | null;
  companyName?: string | null;
  companyTaxCode?: string | null;
  companyAddress?: string | null;
  employerRepName?: string | null;
  candidateName?: string | null;
  candidateEmail?: string | null;
  candidatePhone?: string | null;
}

@Injectable()
export class ContractPdfGeneratorService {
  private readonly logger = new Logger(ContractPdfGeneratorService.name);

  private resolveFontPath(fileName: string): string | null {
    const candidates = [
      path.resolve(process.cwd(), 'assets', 'fonts', fileName),
      path.resolve(process.cwd(), 'backend', 'assets', 'fonts', fileName),
      path.resolve(__dirname, '..', '..', '..', 'assets', 'fonts', fileName),
      path.resolve('C:', 'Windows', 'Fonts', fileName),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
    return null;
  }

  private getContractTitle(type: string): string {
    switch (type) {
      case 'PROBATION':
        return 'HỢP ĐỒNG THỬ VIỆC';
      case 'INTERNSHIP':
        return 'THỎA THUẬN THỰC TẬP VÀ ĐÀO TẠO NGHỀ';
      case 'INDEFINITE':
        return 'HỢP ĐỒNG LAO ĐỘNG KHÔNG XÁC ĐỊNH THỜI HẠN';
      case 'FIXED_TERM':
      default:
        return 'HỢP ĐỒNG LAO ĐỘNG XÁC ĐỊNH THỜI HẠN';
    }
  }

  private getLegalPreamble(type: string): string {
    switch (type) {
      case 'PROBATION':
        return 'Căn cứ Điều 24, Điều 25, Điều 26 Bộ luật Lao động số 45/2019/QH14 thông qua ngày 20/11/2019 và nhu cầu thử việc của hai bên.';
      case 'INTERNSHIP':
        return 'Căn cứ Bộ luật Dân sự số 91/2015/QH13, Luật Giáo dục đại học và nhu cầu tiếp nhận, hướng dẫn kỹ năng thực tế cho thực tập sinh tại doanh nghiệp.';
      default:
        return 'Căn cứ Bộ luật Lao động nước Cộng hòa Xã hội Chủ nghĩa Việt Nam số 45/2019/QH14 và các văn bản quy định chi tiết thi hành hiện hành.';
    }
  }

  private formatDate(value?: Date | string | null): string {
    if (!value) return 'Không xác định thời hạn';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleDateString('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  }

  private formatDateTime(value?: Date | string | null): string {
    if (!value) return 'Chưa ký';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  }

  async generateA4Pdf(input: ContractPdfInput): Promise<Buffer> {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const PDFDocument = require('pdfkit');
    return new Promise((resolve, reject) => {
      // Standard A4: 595.28 x 841.89 pt, official VN administrative margins
      const doc = new PDFDocument({
        size: 'A4',
        margins: { top: 56, bottom: 56, left: 70, right: 56 },
        info: {
          Title: `${this.getContractTitle(input.contractType)} - ${input.contractNumber}`,
          Author: input.companyName || 'SmartRecruit AI',
          Subject: `Hợp đồng lao động số ${input.contractNumber}`,
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err: Error) => {
        this.logger.error(`PDF generation error: ${err.message}`);
        reject(err);
      });

      const regularFont = this.resolveFontPath('arial.ttf');
      const boldFont = this.resolveFontPath('arialbd.ttf');
      const italicFont = this.resolveFontPath('ariali.ttf');

      const fontRegular = regularFont ? 'VN-Regular' : 'Helvetica';
      const fontBold = boldFont ? 'VN-Bold' : 'Helvetica-Bold';
      const fontItalic = italicFont ? 'VN-Italic' : 'Helvetica-Oblique';

      if (regularFont) doc.registerFont('VN-Regular', regularFont);
      if (boldFont) doc.registerFont('VN-Bold', boldFont);
      if (italicFont) doc.registerFont('VN-Italic', italicFont);

      // 1. Quốc hiệu - Tiêu ngữ
      doc.font(fontBold).fontSize(11).fillColor('#111827')
        .text('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', { align: 'center' });
      doc.font(fontBold).fontSize(10.5)
        .text('Độc lập - Tự do - Hạnh phúc', { align: 'center' });
      doc.moveDown(0.2);
      const centerX = doc.page.width / 2;
      doc.moveTo(centerX - 65, doc.y).lineTo(centerX + 65, doc.y).lineWidth(0.8).stroke('#374151');
      doc.moveDown(1);

      // 2. Tiêu đề hợp đồng
      doc.font(fontBold).fontSize(14).fillColor('#1F2937')
        .text(this.getContractTitle(input.contractType), { align: 'center' });
      doc.font(fontRegular).fontSize(10).fillColor('#4B5563')
        .text(`Số: ${input.contractNumber}`, { align: 'center' });
      doc.moveDown(0.6);

      // Căn cứ pháp lý
      doc.font(fontItalic).fontSize(9.5).fillColor('#374151')
        .text(this.getLegalPreamble(input.contractType), { align: 'justify' });
      doc.moveDown(0.8);

      // 3. Thông tin hai bên
      const sectionHeading = (title: string) => {
        doc.moveDown(0.4);
        doc.font(fontBold).fontSize(10.5).fillColor('#1F2937').text(title);
        doc.moveDown(0.25);
      };

      const fieldRow = (label: string, value: string) => {
        doc.font(fontBold).fontSize(9.5).fillColor('#1F2937').text(`${label}: `, { continued: true });
        doc.font(fontRegular).fontSize(9.5).fillColor('#111827').text(value);
      };

      sectionHeading('BÊN A: NGƯỜI SỬ DỤNG LAO ĐỘNG');
      fieldRow('Tên doanh nghiệp', input.companyName || 'Đang cập nhật');
      if (input.companyTaxCode) {
        fieldRow('Mã số thuế', input.companyTaxCode);
      }
      fieldRow('Đại diện bởi', input.employerRepName || 'Đại diện tuyển dụng');
      fieldRow('Địa chỉ', input.companyAddress || input.workLocation || 'Đang cập nhật');

      sectionHeading('BÊN B: NGƯỜI LAO ĐỘNG');
      fieldRow('Họ và tên', input.candidateName || 'Đang cập nhật');
      fieldRow('Email', input.candidateEmail || 'Đang cập nhật');
      if (input.candidatePhone) {
        fieldRow('Số điện thoại', input.candidatePhone);
      }

      // 4. Các điều khoản chính
      const salaryFormatted = `${Number(input.salary || 0).toLocaleString('vi-VN')} ${input.currency || 'VND'}/tháng`;

      sectionHeading('ĐIỀU 1: CÔNG VIỆC, ĐỊA ĐIỂM VÀ THỜI HẠN HỢP ĐỒNG');
      fieldRow('Chức danh chuyên môn', input.jobTitle);
      fieldRow('Hình thức làm việc', input.workType || 'Toàn thời gian');
      fieldRow('Địa điểm làm việc', input.workLocation || 'Theo sự phân công của Bên A');
      fieldRow('Thời gian làm việc', input.workingHours || 'Thứ 2 - Thứ 6 (8h30 - 17h30)');
      fieldRow('Ngày bắt đầu hiệu lực', this.formatDate(input.startDate));
      fieldRow('Ngày kết thúc', input.contractType === 'INDEFINITE' ? 'Không xác định thời hạn' : this.formatDate(input.endDate));

      sectionHeading('ĐIỀU 2: MỨC LƯƠNG, THỬ VIỆC VÀ PHÚC LỢI');
      fieldRow('Mức lương chính thức', salaryFormatted);
      if (input.contractType !== 'INTERNSHIP' && (input.probationPeriodMonths ?? 0) > 0) {
        fieldRow(
          'Thời gian & lương thử việc',
          `${input.probationPeriodMonths} tháng — hưởng ${input.probationSalaryRate ?? 85}% mức lương chính thức (tuân thủ Điều 25 & 26 BLLĐ 2019)`,
        );
      }
      if (input.benefits) {
        fieldRow('Phụ cấp & Phúc lợi', input.benefits);
      }
      if (input.contractType !== 'INTERNSHIP') {
        doc.font(fontRegular).fontSize(9.5).fillColor('#111827')
          .text(
            '- Chế độ bảo hiểm & nghỉ phép: Thực hiện đóng BHXH, BHYT, BHTN và hưởng tối thiểu 12 ngày nghỉ hằng năm có hưởng lương theo quy định của Bộ luật Lao động 2019.',
            { align: 'justify' },
          );
      }

      if (input.customTerms) {
        sectionHeading('ĐIỀU 3: ĐIỀU KHOẢN BỔ SUNG');
        doc.font(fontRegular).fontSize(9.5).fillColor('#111827')
          .text(input.customTerms, { align: 'justify' });
      }

      // 5. Chữ ký hai bên
      doc.moveDown(1.4);
      if (doc.y > doc.page.height - 190) {
        doc.addPage();
      }

      const sigTopY = doc.y;
      const colWidth = (doc.page.width - doc.page.margins.left - doc.page.margins.right) / 2;
      const leftX = doc.page.margins.left;
      const rightX = leftX + colWidth;

      doc.font(fontBold).fontSize(10).fillColor('#1F2937')
        .text('ĐẠI DIỆN BÊN A', leftX, sigTopY, { width: colWidth, align: 'center' });
      doc.font(fontBold).fontSize(10).fillColor('#1F2937')
        .text('NGƯỜI LAO ĐỘNG (BÊN B)', rightX, sigTopY, { width: colWidth, align: 'center' });

      const subY = sigTopY + 16;
      doc.font(fontItalic).fontSize(8.5).fillColor('#6B7280')
        .text('(Ký, ghi rõ họ tên)', leftX, subY, { width: colWidth, align: 'center' });
      doc.font(fontItalic).fontSize(8.5).fillColor('#6B7280')
        .text('(Ký, ghi rõ họ tên)', rightX, subY, { width: colWidth, align: 'center' });

      const statusY = subY + 26;
      doc.font(fontBold).fontSize(9.5).fillColor(input.employerSignedAt ? '#2563EB' : '#9CA3AF')
        .text(
          input.employerSignedAt ? `ĐÃ KÝ ĐIỆN TỬ\n${this.formatDateTime(input.employerSignedAt)}` : 'Chưa ký',
          leftX,
          statusY,
          { width: colWidth, align: 'center' },
        );
      doc.font(fontBold).fontSize(9.5).fillColor(input.candidateSignedAt ? '#2563EB' : '#9CA3AF')
        .text(
          input.candidateSignedAt ? `ĐÃ KÝ ĐIỆN TỬ\n${this.formatDateTime(input.candidateSignedAt)}` : 'Chưa ký',
          rightX,
          statusY,
          { width: colWidth, align: 'center' },
        );

      const nameY = statusY + 38;
      doc.font(fontBold).fontSize(10).fillColor('#1F2937')
        .text(input.employerRepName || input.companyName || '', leftX, nameY, { width: colWidth, align: 'center' });
      doc.font(fontBold).fontSize(10).fillColor('#1F2937')
        .text(input.candidateName || '', rightX, nameY, { width: colWidth, align: 'center' });

      // 6. Khung chứng thực điện tử
      doc.y = nameY + 32;
      if (input.publicLookupCode || input.pdfSha256Hash) {
        doc.moveTo(leftX, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).lineWidth(0.5).stroke('#D1D5DB');
        doc.moveDown(0.4);
        doc.font(fontBold).fontSize(8.5).fillColor('#2563EB')
          .text('CHỨNG THỰC TOÀN VẸN ĐIỆN TỬ — SMARTRECRUIT AI');
        if (input.publicLookupCode) {
          doc.font(fontRegular).fontSize(8).fillColor('#4B5563')
            .text(`Mã tra cứu công khai: ${input.publicLookupCode}`);
        }
        if (input.pdfSha256Hash) {
          doc.font(fontRegular).fontSize(7.5).fillColor('#4B5563')
            .text(`Mã băm SHA-256: ${input.pdfSha256Hash}`);
        }
      }

      doc.end();
    });
  }
}
