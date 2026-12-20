import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockPrisma,
  mockValidateCreatorCode,
  mockRecordCreatorPurchase,
  mockGetOrCreateActiveSeason,
  mockIsLegacyClaimedArray,
  mockParseClaimedLevels,
  mockSerializeClaimedLevels,
} = vi.hoisted(() => ({
  mockPrisma: {
    systemLog: { findFirst: vi.fn(), create: vi.fn() },
    user: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    platformSubscription: { findUnique: vi.fn(), upsert: vi.fn() },
    stardustTransaction: { create: vi.fn() },
    season: { findFirst: vi.fn() },
    userSeasonPass: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn() },
    $transaction: vi.fn(),
  },
  mockValidateCreatorCode: vi.fn(),
  mockRecordCreatorPurchase: vi.fn(),
  mockGetOrCreateActiveSeason: vi.fn(),
  mockIsLegacyClaimedArray: vi.fn(),
  mockParseClaimedLevels: vi.fn(),
  mockSerializeClaimedLevels: vi.fn(),
}));

vi.mock('../../database/prisma', () => ({ default: mockPrisma }));
vi.mock('../creators/creator-codes.service', () => ({
  validateCreatorCode: mockValidateCreatorCode,
  recordCreatorPurchase: mockRecordCreatorPurchase,
}));
vi.mock('../ecosystem/seasons.service', () => ({
  getOrCreateActiveSeason: mockGetOrCreateActiveSeason,
  isLegacyClaimedArray: mockIsLegacyClaimedArray,
  parseClaimedLevels: mockParseClaimedLevels,
  serializeClaimedLevels: mockSerializeClaimedLevels,
}));

import { handleKofiWebhook } from './kofi.service';

const TOKEN = 'test-kofi-secret-token';

describe('Ko-fi webhook handler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.KOFI_VERIFICATION_TOKEN = TOKEN;
    mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(mockPrisma));
    mockPrisma.systemLog.findFirst.mockResolvedValue(null);
    mockPrisma.systemLog.create.mockResolvedValue({ id: 'log-1' });
    mockPrisma.user.update.mockResolvedValue({});
    mockPrisma.stardustTransaction.create.mockResolvedValue({});
    mockPrisma.platformSubscription.findUnique.mockResolvedValue(null);
    mockPrisma.platformSubscription.upsert.mockResolvedValue({});
    mockRecordCreatorPurchase.mockResolvedValue(undefined);
    mockGetOrCreateActiveSeason.mockResolvedValue({ id: 's1', name: 'Temporada 1' });
    mockSerializeClaimedLevels.mockReturnValue('{"free":[],"premium":[],"openedChests":[]}');
    mockIsLegacyClaimedArray.mockReturnValue(false);
  });

  it('returns 503 when KOFI_VERIFICATION_TOKEN is missing', async () => {
    delete process.env.KOFI_VERIFICATION_TOKEN;
    await expect(handleKofiWebhook({ data: '{}' })).rejects.toMatchObject({ statusCode: 503 });
  });

  it('returns 401 on invalid verification_token', async () => {
    await expect(
      handleKofiWebhook({
        data: JSON.stringify({
          verification_token: 'wrong-token',
          kofi_transaction_id: 'tx-1',
          currency: 'USD',
          amount: '5.99',
        }),
      })
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  it('returns alreadyProcessed on duplicate kofi_transaction_id', async () => {
    mockPrisma.systemLog.findFirst.mockResolvedValue({ id: 'existing' });
    const res = await handleKofiWebhook({
      data: JSON.stringify({
        verification_token: TOKEN,
        kofi_transaction_id: 'tx-dup',
        currency: 'USD',
        amount: '5.99',
        type: 'Subscription',
        tier_name: 'Nova Pro',
      }),
    });
    expect(res).toEqual({ received: true, alreadyProcessed: true });
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });

  it('activates Nova Pro by @username with creator code bonus and commission', async () => {
    mockPrisma.user.findFirst.mockResolvedValue({ id: 'u-1', username: 'Aleja', email: 'aleja@test.com' });
    mockValidateCreatorCode.mockResolvedValue({ valid: true });

    const res = await handleKofiWebhook({
      data: JSON.stringify({
        verification_token: TOKEN,
        kofi_transaction_id: 'tx-nova',
        currency: 'USD',
        amount: '5.99',
        type: 'Subscription',
        tier_name: 'Nova Pro',
        email: 'other@test.com',
        message: 'Hola! Soy @Aleja codigo:GUREN',
      }),
    });

    expect(res).toMatchObject({ received: true, type: 'PLAN_SUSCRIPTION', planKey: 'NOVA', bonusStardust: 1650 });
    expect(mockPrisma.platformSubscription.upsert).toHaveBeenCalled();
    expect(mockPrisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'u-1' },
        data: expect.objectContaining({ plan: 'NOVA', stardust: { increment: 1650 } }),
      })
    );
    expect(mockRecordCreatorPurchase).toHaveBeenCalledWith({
      code: 'GUREN',
      totalAmount: 5.99,
      buyerId: 'u-1',
      orderId: 'KOFI_tx-nova',
      itemType: 'PLAN_SUSCRIPTION',
    });
  });

  it('activates Verificación by email', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'u-2', username: 'User2', email: 'u2@test.com' });
    mockPrisma.user.findUnique
      .mockResolvedValueOnce({ id: 'u-2', username: 'User2', email: 'u2@test.com' })
      .mockResolvedValueOnce({ verifiedUntil: null });

    const res = await handleKofiWebhook({
      data: JSON.stringify({
        verification_token: TOKEN,
        kofi_transaction_id: 'tx-ver',
        currency: 'USD',
        amount: '1.50',
        type: 'Subscription',
        tier_name: 'Verificación',
        email: 'U2@TEST.COM',
        message: '',
      }),
    });

    expect(res).toMatchObject({ received: true, type: 'VERIFICATION', userId: 'u-2' });
    expect(mockPrisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'u-2' },
        data: { verifiedUntil: expect.any(Date) },
      })
    );
  });

  it('activates Pase Estelar + Impulso (e0f58ffcb4) with +10 levels and +2500 stardust', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'u-3', username: 'User3', email: 'u3@test.com' });
    mockPrisma.season.findFirst.mockResolvedValue({ id: 's1', name: 'Temporada 1' });
    mockPrisma.userSeasonPass.findUnique.mockResolvedValue({
      id: 'pass-1',
      level: 5,
      isPremium: false,
      claimedLevels: '{"free":[],"premium":[],"openedChests":[]}',
    });

    const res = await handleKofiWebhook({
      data: JSON.stringify({
        verification_token: TOKEN,
        kofi_transaction_id: 'tx-boost',
        currency: 'USD',
        amount: '7.99',
        type: 'Shop Order',
        email: 'u3@test.com',
        shop_items: [{ direct_link_code: 'e0f58ffcb4', quantity: 1 }],
      }),
    });

    expect(res).toMatchObject({ received: true, type: 'SEASON_PASS_BOOST', bonusStardust: 2500 });
    expect(mockPrisma.userSeasonPass.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'pass-1' },
        data: expect.objectContaining({ isPremium: true, level: 15 }),
      })
    );
    expect(mockPrisma.user.update).toHaveBeenCalledWith({
      where: { id: 'u-3' },
      data: { stardust: { increment: 2500 } },
    });
  });

  it('skips downgrade when user already has active STELLAR and buys ASTRO', async () => {
    const future = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'u-4', username: 'User4', email: 'u4@test.com' });
    mockPrisma.platformSubscription.findUnique.mockResolvedValue({
      plan: 'STELLAR',
      status: 'ACTIVE',
      currentPeriodEnd: future,
    });

    const res = await handleKofiWebhook({
      data: JSON.stringify({
        verification_token: TOKEN,
        kofi_transaction_id: 'tx-down',
        currency: 'USD',
        amount: '2.99',
        type: 'Subscription',
        tier_name: 'Astro',
        email: 'u4@test.com',
      }),
    });

    expect(res).toEqual({ received: true, skipped: true, reason: 'HIGHER_PLAN_ACTIVE' });
    expect(mockPrisma.platformSubscription.upsert).not.toHaveBeenCalled();
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });

  it('logs KOFI_UNMATCHED and returns 200 when no user matches', async () => {
    mockPrisma.user.findFirst.mockResolvedValue(null);
    mockPrisma.user.findUnique.mockResolvedValue(null);

    const res = await handleKofiWebhook({
      data: JSON.stringify({
        verification_token: TOKEN,
        kofi_transaction_id: 'tx-miss',
        currency: 'USD',
        amount: '3.99',
        type: 'Shop Order',
        email: 'nobody@test.com',
        message: '@noexiste',
        shop_items: [{ direct_link_code: 'd093f7edbf', quantity: 1 }],
      }),
    });

    expect(res).toEqual({ received: true, matched: false, reason: 'USER_NOT_FOUND' });
    expect(mockPrisma.systemLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ level: 'WARN', message: 'KOFI_UNMATCHED:tx-miss' }),
      })
    );
  });
});
