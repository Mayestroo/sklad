/** Sales order statuses — same wording as frontend/src/lib/constants/statuses.ts. */
const LABELS: Record<string, { uz: string; ru: string }> = {
  NEW: { uz: 'Yangi', ru: 'Новый' },
  PENDING_APPROVAL: { uz: 'Tasdiqlashda', ru: 'На согласовании' },
  APPROVED: { uz: 'Tasdiqlangan', ru: 'Согласован' },
  ACCEPTED: { uz: 'Qabul qilindi', ru: 'Принят' },
  PROCESSING: { uz: 'Yig‘ilmoqda', ru: 'В сборке' },
  SENT_TO_PRODUCTION: { uz: 'Ishlab chiqarishga yuborilgan', ru: 'Передан в пр-во' },
  IN_PRODUCTION: { uz: 'Ishlab chiqarilmoqda', ru: 'В производстве' },
  PARTIALLY_READY: { uz: 'Qisman tayyor', ru: 'Частично готов' },
  READY: { uz: 'Tayyor', ru: 'Готов' },
  AWAITING_PAYMENT: { uz: 'To‘lov kutilmoqda', ru: 'Ожидает оплаты' },
  PAYMENT_CONFIRMED: { uz: 'To‘lov tasdiqlandi', ru: 'Оплата подтверждена' },
  READY_TO_SHIP: { uz: 'Jo‘natishga tayyor', ru: 'Готов к отгрузке' },
  READY_FOR_SHIPMENT: { uz: 'Jo‘natishga tayyor', ru: 'Готов к отгрузке' },
  PARTIALLY_SHIPPED: { uz: 'Qisman jo‘natilgan', ru: 'Частично отгружен' },
  SHIPPED: { uz: 'Jo‘natilgan', ru: 'Отгружен' },
  COMPLETED: { uz: 'Bajarildi', ru: 'Завершён' },
  CANCELLED: { uz: 'Bekor qilingan', ru: 'Отменён' },
};

export function orderStatusLabel(status: string, locale: 'uz' | 'ru'): string {
  return LABELS[status]?.[locale] ?? status;
}
