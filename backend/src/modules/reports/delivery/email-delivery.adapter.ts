import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { DeliveryAttachment } from './telegram-delivery.adapter';

interface NodemailerTransportLike {
  sendMail(opts: Record<string, unknown>): Promise<unknown>;
}

interface NodemailerLike {
  createTransport(opts: Record<string, unknown>): NodemailerTransportLike;
}

/**
 * Optional SMTP email delivery adapter using dynamically resolved `nodemailer`.
 * Fails explicitly when SMTP env vars or nodemailer are missing (ADR 0022).
 */
@Injectable()
export class EmailDeliveryAdapter {
  isConfigured(): boolean {
    return Boolean(
      process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim(),
    );
  }

  async sendReport(params: {
    to: string;
    subject: string;
    text: string;
    attachment: DeliveryAttachment;
  }): Promise<void> {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException(
        'Email SMTP sozlanmagan (SMTP_HOST/SMTP_USER/SMTP_PASS) / Email SMTP не настроен (SMTP_HOST/SMTP_USER/SMTP_PASS)',
      );
    }

    let nodemailer: NodemailerLike;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      nodemailer = require('nodemailer') as NodemailerLike;
    } catch {
      throw new ServiceUnavailableException(
        'Email yuborish uchun nodemailer o‘rnatilmagan / Для отправки email не установлен nodemailer',
      );
    }

    const port = Number(process.env.SMTP_PORT || 587);
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST!.trim(),
      port,
      secure: port === 465,
      auth: {
        user: process.env.SMTP_USER!.trim(),
        pass: process.env.SMTP_PASS!.trim(),
      },
    });

    await transport.sendMail({
      from: process.env.SMTP_FROM?.trim() || process.env.SMTP_USER!.trim(),
      to: params.to,
      subject: params.subject,
      text: params.text,
      attachments: [
        {
          filename: params.attachment.fileName,
          content: params.attachment.buffer,
          contentType: params.attachment.mimeType,
        },
      ],
    });
  }
}
