import { prisma } from '../../database';

export const followUser = (followerId: string, followingId: string) => {
  return prisma.follow.create({
    data: {
      followerId,
      followingId,
    },
  });
};

export const unfollowUser = (followerId: string, followingId: string) => {
  return prisma.follow.delete({
    where: {
      followerId_followingId: {
        followerId,
        followingId,
      },
    },
  });
};

export const isFollowing = (followerId: string, followingId: string) => {
  return prisma.follow.findUnique({
    where: {
      followerId_followingId: {
        followerId,
        followingId,
      },
    },
  });
};

export const getFollowers = (userId: string) => {
  return prisma.follow.findMany({
    where: { followingId: userId },
    include: {
      follower: {
        select: {
          id: true,
          username: true,
          avatarUrl: true,
          role: true,
          plan: true,
          profileFrame: true,
          verifiedUntil: true,
          note: true,
          noteColor: true,
          noteUpdatedAt: true,
          noteExpiresAt: true,
          vtuberProfile: {
            select: {
              displayName: true,
              avatarUrl: true,
              isVerified: true,
            },
          },
          purchases: {
            where: { equipped: true },
            include: { item: true },
          },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
};

export const getFollowing = (userId: string) => {
  return prisma.follow.findMany({
    where: { followerId: userId },
    include: {
      following: {
        select: {
          id: true,
          username: true,
          avatarUrl: true,
          role: true,
          plan: true,
          profileFrame: true,
          verifiedUntil: true,
          note: true,
          noteColor: true,
          noteUpdatedAt: true,
          noteExpiresAt: true,
          vtuberProfile: {
            select: {
              displayName: true,
              avatarUrl: true,
              isVerified: true,
            },
          },
          purchases: {
            where: { equipped: true },
            include: { item: true },
          },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
};

export const getFollowersCount = (userId: string) => {
  return prisma.follow.count({
    where: { followingId: userId },
  });
};

export const getFollowingCount = (userId: string) => {
  return prisma.follow.count({
    where: { followerId: userId },
  });
};

export const getMutualFriends = async (userId: string) => {
  const [followingRows, acceptedFriends] = await Promise.all([
    prisma.follow.findMany({
      where: { followerId: userId },
      select: { followingId: true, createdAt: true },
    }),
    prisma.friend.findMany({
      where: {
        status: 'ACCEPTED',
        OR: [{ senderId: userId }, { receiverId: userId }],
      },
      select: { senderId: true, receiverId: true, updatedAt: true },
    }),
  ]);

  const friendTimestamps = new Map<string, number>();

  if (followingRows.length > 0) {
    const myFollowTimes = new Map<string, number>();
    for (const row of followingRows) {
      if (row.followingId !== userId) {
        myFollowTimes.set(row.followingId, row.createdAt.getTime());
      }
    }

    const followingIds = Array.from(myFollowTimes.keys());
    if (followingIds.length > 0) {
      const reciprocalRows = await prisma.follow.findMany({
        where: {
          followingId: userId,
          followerId: { in: followingIds },
        },
        select: { followerId: true, createdAt: true },
      });

      for (const row of reciprocalRows) {
        if (row.followerId === userId) continue;
        const myTime = myFollowTimes.get(row.followerId) ?? 0;
        const mutualTime = Math.max(myTime, row.createdAt.getTime());
        const prev = friendTimestamps.get(row.followerId) ?? 0;
        friendTimestamps.set(row.followerId, Math.max(prev, mutualTime));
      }
    }
  }

  for (const fr of acceptedFriends) {
    const otherId = fr.senderId === userId ? fr.receiverId : fr.senderId;
    if (otherId === userId) continue;
    const prev = friendTimestamps.get(otherId) ?? 0;
    friendTimestamps.set(otherId, Math.max(prev, fr.updatedAt.getTime()));
  }

  if (friendTimestamps.size === 0) return [];

  const orderedIds = Array.from(friendTimestamps.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);

  const users = await prisma.user.findMany({
    where: {
      id: { in: orderedIds },
      status: 'ACTIVE',
    },
    select: {
      id: true,
      username: true,
      displayName: true,
      avatarUrl: true,
      role: true,
      plan: true,
      profileFrame: true,
      verifiedUntil: true,
      vtuberProfile: {
        select: {
          displayName: true,
          avatarUrl: true,
          isVerified: true,
        },
      },
    },
  });

  const userMap = new Map(users.map(u => [u.id, u]));
  return orderedIds
    .map(id => userMap.get(id))
    .filter((u): u is NonNullable<typeof u> => Boolean(u));
};
