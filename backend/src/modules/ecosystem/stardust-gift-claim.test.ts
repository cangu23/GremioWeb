import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockPrisma, mockEmitNotification } = vi.hoisted(() => {
  const userFindUnique = vi.fn();
  const userFindFirst = vi.fn();
  const userFindUniqueOrThrow = vi.fn();
  const userUpdateMany = vi.fn();
  const userUpdate = vi.fn();
  const stardustTransactionCreate = vi.fn();
  const notificationFindUnique = vi.fn();
  const notificationCreate = vi.fn();
  const notificationUpdateMany = vi.fn();
  const notificationUpdate = vi.fn();

  const tx = {
    user: {
      findUnique: userFindUnique,
      findFirst: userFindFirst,
      findUniqueOrThrow: userFindUniqueOrThrow,
      updateMany: userUpdateMany,
      update: userUpdate,
    },
    stardustTransaction: {
      create: stardustTransactionCreate,
    },
    notification: {
      findUnique: notificationFindUnique,
      create: notificationCreate,
      updateMany: notificationUpdateMany,
      update: notificationUpdate,
    },
  };

  return {
    mockPrisma: {
      ...tx,
      $transaction: vi.fn(async (cb: any) => cb(tx)),
    },
    mockEmitNotification: vi.fn(),
  };
});

vi.mock('../../database/prisma', () => ({ default: mockPrisma }));
vi.mock('../notifications/emit-notification', () => ({
  emitNotification: mockEmitNotification,
}));

import {
  STARDUST_GIFT_CLAIMED_PREFIX,
  STARDUST_GIFT_PENDING_PREFIX,
  claimStardustGift,
  transferStardust,
} from './stardust.service';

describe('Stardust gift escrow (transfer -> open/claim)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('debits sender, does NOT credit recipient immediately, creates GIFT_PENDING notification and emits socket event', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 'sender-1',
      username: 'guren',
      stardust: 500,
      role: 'USER',
    });
    mockPrisma.user.findFirst.mockResolvedValue({
      id: 'recip-1',
      username: 'aleja',
      email: 'aleja@example.com',
    });
    mockPrisma.user.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.user.findUniqueOrThrow.mockResolvedValue({ stardust: 350 });
    mockPrisma.stardustTransaction.create.mockResolvedValue({ id: 'tx-1' });
    mockPrisma.notification.create.mockImplementation(async ({ data }: any) => ({
      id: 'notif-1',
      ...data,
    }));

    const result = await transferStardust('sender-1', 'aleja', 150, '¡Para ti!');

    expect(result.success).toBe(true);
    expect(result.pendingClaim).toBe(true);
    expect(result.newBalance).toBe(350);
    expect(result.notificationId).toBe('notif-1');

    // Sender debited atomically
    expect(mockPrisma.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'sender-1', stardust: { gte: 150 } },
      data: { stardust: { decrement: 150 } },
    });
    // Recipient MUST NOT be credited yet
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
    // Only sender's negative ledger entry created
    expect(mockPrisma.stardustTransaction.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.stardustTransaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 'sender-1', amount: -150 }),
    });

    // Notification stored with GIFT_PENDING payload and emitted after tx
    const createdArg = mockPrisma.notification.create.mock.calls[0][0].data;
    expect(createdArg.referenceId.startsWith(STARDUST_GIFT_PENDING_PREFIX)).toBe(true);
    const parsed = JSON.parse(createdArg.referenceId.slice(STARDUST_GIFT_PENDING_PREFIX.length));
    expect(parsed).toEqual({
      amount: 150,
      senderId: 'sender-1',
      senderUsername: 'guren',
      message: '¡Para ti!',
    });
    expect(mockEmitNotification).toHaveBeenCalledTimes(1);
  });

  it('credits recipient exactly once on claimStardustGift and transitions referenceId to GIFT_CLAIMED', async () => {
    const pendingRef = `${STARDUST_GIFT_PENDING_PREFIX}${JSON.stringify({
      amount: 200,
      senderId: 'sender-1',
      senderUsername: 'guren',
      message: 'Felicidades',
    })}`;

    mockPrisma.notification.findUnique.mockResolvedValue({
      id: 'notif-2',
      userId: 'recip-1',
      type: 'STARDUST_RECEIVED',
      referenceId: pendingRef,
      read: false,
    });
    mockPrisma.notification.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.user.update.mockResolvedValue({ stardust: 700 });
    mockPrisma.stardustTransaction.create.mockResolvedValue({ id: 'tx-2' });

    const result = await claimStardustGift('recip-1', 'notif-2');

    expect(result).toEqual({
      success: true,
      claimed: true,
      alreadyClaimed: false,
      amount: 200,
      newBalance: 700,
      senderUsername: 'guren',
      giftMessage: 'Felicidades',
    });
    expect(mockPrisma.notification.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'notif-2',
        userId: 'recip-1',
        referenceId: pendingRef,
      },
      data: {
        referenceId: `${STARDUST_GIFT_CLAIMED_PREFIX}sender-1:200`,
        read: true,
      },
    });
    expect(mockPrisma.user.update).toHaveBeenCalledWith({
      where: { id: 'recip-1' },
      data: { stardust: { increment: 200 } },
      select: { stardust: true },
    });
    expect(mockPrisma.stardustTransaction.create).toHaveBeenCalledWith({
      data: {
        userId: 'recip-1',
        amount: 200,
        reason: 'Regalo recibido de @guren: "Felicidades"',
      },
    });
  });

  it('prevents double-credit when CAS updateMany returns count 0 or gift is already claimed', async () => {
    const pendingRef = `${STARDUST_GIFT_PENDING_PREFIX}${JSON.stringify({
      amount: 200,
      senderId: 'sender-1',
      senderUsername: 'guren',
      message: '',
    })}`;

    mockPrisma.notification.findUnique.mockResolvedValueOnce({
      id: 'notif-3',
      userId: 'recip-1',
      type: 'STARDUST_RECEIVED',
      referenceId: pendingRef,
      read: false,
    });
    mockPrisma.notification.updateMany.mockResolvedValueOnce({ count: 0 });

    const raceResult = await claimStardustGift('recip-1', 'notif-3');
    expect(raceResult.claimed).toBe(false);
    expect(raceResult.alreadyClaimed).toBe(true);
    expect(mockPrisma.user.update).not.toHaveBeenCalled();

    mockPrisma.notification.findUnique.mockResolvedValueOnce({
      id: 'notif-3',
      userId: 'recip-1',
      type: 'STARDUST_RECEIVED',
      referenceId: `${STARDUST_GIFT_CLAIMED_PREFIX}sender-1:200`,
      read: true,
    });

    const repeatResult = await claimStardustGift('recip-1', 'notif-3');
    expect(repeatResult.claimed).toBe(false);
    expect(repeatResult.alreadyClaimed).toBe(true);
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });

  it('treats legacy STARDUST_RECEIVED notifications without GIFT_PENDING prefix as already credited', async () => {
    mockPrisma.notification.findUnique.mockResolvedValue({
      id: 'notif-legacy',
      userId: 'recip-1',
      type: 'STARDUST_RECEIVED',
      referenceId: 'sender-legacy-id',
      read: false,
    });
    mockPrisma.notification.update.mockResolvedValue({ id: 'notif-legacy', read: true });

    const result = await claimStardustGift('recip-1', 'notif-legacy');

    expect(result.success).toBe(true);
    expect(result.claimed).toBe(false);
    expect(result.alreadyClaimed).toBe(true);
    expect(mockPrisma.notification.update).toHaveBeenCalledWith({
      where: { id: 'notif-legacy' },
      data: { read: true },
    });
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });
});
