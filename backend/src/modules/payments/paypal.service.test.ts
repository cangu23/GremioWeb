import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockPrisma, mockValidateCreatorCode } = vi.hoisted(() => ({
  mockPrisma: {
    user: { findUnique: vi.fn() },
    systemLog: { create: vi.fn(), findUnique: vi.fn() },
  },
  mockValidateCreatorCode: vi.fn(),
}));

vi.mock('../../database/prisma', () => ({ default: mockPrisma }));
vi.mock('../creators/creator-codes.service', () => ({
  validateCreatorCode: mockValidateCreatorCode,
  recordCreatorPurchase: vi.fn(),
}));
vi.mock('../ecosystem/seasons.service', () => ({
  getOrCreateActiveSeason: vi.fn(),
  isLegacyClaimedArray: vi.fn(),
  parseClaimedLevels: vi.fn(),
  serializeClaimedLevels: vi.fn(),
}));

import { createPayPalOrder, capturePayPalOrder } from './paypal.service';

describe('Wave 1 PayPal safety', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.PAYPAL_CLIENT_ID = 'client-id';
    process.env.PAYPAL_CLIENT_SECRET = 'client-secret';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ access_token: 'pp-tok' }),
    }));
  });

  it('rejects GIFT_PLAN without recipientId', async () => {
    await expect(
      createPayPalOrder({
        userId: 'buyer-1',
        amount: 2.99,
        type: 'GIFT_PLAN',
        planKey: 'ASTRO',
      })
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('rejects GIFT_PLAN that would downgrade an active STELLAR recipient', async () => {
    const future = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 'victim-1',
      plan: 'STELLAR',
      platformSubscription: { plan: 'STELLAR', status: 'ACTIVE', currentPeriodEnd: future },
    });

    await expect(
      createPayPalOrder({
        userId: 'buyer-1',
        recipientId: 'victim-1',
        amount: 2.99,
        type: 'GIFT_PLAN',
        planKey: 'ASTRO',
      })
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('fails fast before creating PayPal checkout if systemLog.create throws', async () => {
    mockPrisma.systemLog.create.mockRejectedValue(new Error('DB write failed'));

    await expect(
      createPayPalOrder({
        userId: 'buyer-1',
        amount: 2.99,
        type: 'PLAN_SUSCRIPTION',
        planKey: 'ASTRO',
      })
    ).rejects.toThrow('DB write failed');
  });

  it('rejects path-traversal orderId in capturePayPalOrder', async () => {
    mockPrisma.systemLog.findUnique.mockResolvedValue({
      id: 'tx1',
      message: 'PAYPAL_PENDING:CTX1',
      context: JSON.stringify({ userId: 'buyer-1', amount: 2.99 }),
    });

    await expect(
      capturePayPalOrder({
        orderId: '../../v1/invoicing/invoices',
        clientTxId: 'CTX1',
        txId: 'tx1',
        callerUserId: 'buyer-1',
      })
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});
