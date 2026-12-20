import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    creatorCode: {
      findUnique: vi.fn(),
      updateMany: vi.fn(),
      update: vi.fn(),
    },
    creatorPayout: {
      findUnique: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock('../../database/prisma', () => ({ default: mockPrisma }));

import { requestPayout, processPayoutAdmin } from './creator-codes.service';

describe('Wave 1 creator payouts safety', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(mockPrisma));
  });

  it('rejects NaN / non-finite withdrawal amounts before touching DB balance', async () => {
    mockPrisma.creatorCode.findUnique.mockResolvedValue({ id: 'cc1', userId: 'u1', balance: 50 });

    await expect(requestPayout('u1', NaN, 'creator@example.com')).rejects.toMatchObject({ statusCode: 400 });
    await expect(requestPayout('u1', Infinity, 'creator@example.com')).rejects.toMatchObject({ statusCode: 400 });
    expect(mockPrisma.creatorCode.updateMany).not.toHaveBeenCalled();
  });

  it('rejects concurrent over-withdrawal when atomic updateMany returns count 0', async () => {
    mockPrisma.creatorCode.findUnique.mockResolvedValue({ id: 'cc1', userId: 'u1', balance: 20 });
    mockPrisma.creatorCode.updateMany.mockResolvedValue({ count: 0 });

    await expect(requestPayout('u1', 20, 'creator@example.com')).rejects.toMatchObject({ statusCode: 400 });
    expect(mockPrisma.creatorPayout.create).not.toHaveBeenCalled();
  });

  it('rejects invalid admin action without refunding balance', async () => {
    await expect(
      processPayoutAdmin('p1', 'APPROVE' as any)
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('prevents double-refund race when payout is already processed', async () => {
    mockPrisma.creatorPayout.findUnique.mockResolvedValue({
      id: 'p1',
      creatorCodeId: 'cc1',
      amount: 15,
      status: 'PENDING',
    });
    mockPrisma.creatorPayout.updateMany.mockResolvedValue({ count: 0 });

    await expect(processPayoutAdmin('p1', 'REJECTED')).rejects.toMatchObject({ statusCode: 409 });
    expect(mockPrisma.creatorCode.update).not.toHaveBeenCalled();
  });
});
