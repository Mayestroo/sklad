import { Injectable, ServiceUnavailableException } from '@nestjs/common';

export interface DeliveryAttachment {
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}

/**
 * Pure Node fetch adapter for the Telegram Bot API (zero extra dependencies).
 * Requires `TELEGRAM_BOT_TOKEN` env var; fails explicitly when unconfigured.
 */
@Injectable()
export class TelegramDeliveryAdapter {
  isConfigured(): boolean {
    return Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());
  }

  async sendDocument(params: {
    chatId: string;
    caption: string;
    attachment: DeliveryAttachment;
  }): Promise<void> {
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    if (!token) {
      throw new ServiceUnavailableException(
        'Telegram bot sozlanmagan (TELEGRAM_BOT_TOKEN yo‘q) / Telegram-бот не настроен (отсутствует TELEGRAM_BOT_TOKEN)',
      );
    }

    const form = new FormData();
    form.append('chat_id', params.chatId);
    form.append('caption', params.caption.slice(0, 1024));
    const blob = new Blob([new Uint8Array(params.attachment.buffer)], {
      type: params.attachment.mimeType,
    });
    form.append('document', blob, params.attachment.fileName);

    const res = await fetch(
      `https://api.telegram.org/bot${token}/sendDocument`,
      {
        method: 'POST',
        body: form,
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText);
      throw new Error(
        `Telegram API error (${res.status}): ${text.slice(0, 300)}`,
      );
    }
  }
}
