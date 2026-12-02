import {
  chunk,
  EXPO_PUSH_TOKEN,
  mayReceive,
  orderDecisionText,
  paymentReceivedText,
  type PushRecipient,
} from './push-events';

const user = (over: Partial<PushRecipient> = {}): PushRecipient => ({
  userId: 'u1',
  roles: [],
  permissions: [],
  ...over,
});

describe('mayReceive', () => {
  it('sends approvals only to managers who can see sales', () => {
    expect(
      mayReceive(
        'order.approval',
        user({ roles: ['manager'], permissions: ['sales:view'] }),
      ),
    ).toBe(true);
    expect(
      mayReceive('order.approval', user({ permissions: ['sales:view'] })),
    ).toBe(false);
    expect(mayReceive('order.approval', user({ roles: ['manager'] }))).toBe(
      false,
    );
  });

  it('sends a decision only to the users named for it', () => {
    const seller = user({ permissions: ['sales:view'] });
    expect(mayReceive('order.decision', seller, { userIds: ['u1'] })).toBe(
      true,
    );
    expect(mayReceive('order.decision', seller, { userIds: ['u2'] })).toBe(
      false,
    );
    expect(mayReceive('order.decision', seller)).toBe(false);
  });

  it('sends money in to cash-desk viewers; company admins see everything', () => {
    expect(
      mayReceive('payment.received', user({ permissions: ['finance:view'] })),
    ).toBe(true);
    expect(
      mayReceive('payment.received', user({ permissions: ['sales:view'] })),
    ).toBe(false);
    expect(
      mayReceive('payment.received', user({ roles: ['company_admin'] })),
    ).toBe(true);
  });
});

describe('texts', () => {
  it('formats money with its currency and localizes the account name', () => {
    const t = paymentReceivedText({
      amount: 1500000,
      currency: 'UZS',
      counterparty: null,
      account: { uz: 'Asosiy kassa', ru: 'Основная касса' },
    });
    expect(t.uz.body).toContain('UZS');
    expect(t.uz.body).toContain('Asosiy kassa');
    expect(t.ru.body).toContain('Основная касса');
    expect(
      paymentReceivedText({
        amount: 10,
        currency: 'USD',
        counterparty: 'Ali',
        account: null,
      }).ru.body,
    ).toMatch(/^Ali: .*USD/);
  });

  it('says whether the order was approved or rejected', () => {
    expect(
      orderDecisionText({
        orderNumber: 'SO-1',
        customer: 'Ali',
        approved: true,
      }).uz.title,
    ).toBe('Buyurtma tasdiqlandi');
    expect(
      orderDecisionText({
        orderNumber: 'SO-1',
        customer: null,
        approved: false,
      }),
    ).toEqual({
      uz: { title: 'Buyurtma rad etildi', body: 'SO-1' },
      ru: { title: 'Заказ отклонён', body: 'SO-1' },
    });
  });
});

describe('helpers', () => {
  it('splits messages into batches of 100', () => {
    expect(
      chunk(Array.from({ length: 250 }, (_, i) => i)).map((b) => b.length),
    ).toEqual([100, 100, 50]);
    expect(chunk([])).toEqual([]);
  });

  it('accepts only Expo push tokens', () => {
    expect(EXPO_PUSH_TOKEN.test('ExponentPushToken[xxxxAAAA_-1]')).toBe(true);
    expect(EXPO_PUSH_TOKEN.test('ExpoPushToken[abc]')).toBe(true);
    expect(EXPO_PUSH_TOKEN.test('fcm-raw-token')).toBe(false);
    expect(EXPO_PUSH_TOKEN.test('ExponentPushToken[a] ')).toBe(false);
  });
});
