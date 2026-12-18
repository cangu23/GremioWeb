import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockFindPostById,
  mockFindPostLike,
  mockLikePost,
  mockFindCommentById,
  mockFindCommentLike,
  mockLikeComment,
  mockLikeCount,
  mockLikeDeleteMany,
  mockSystemLogFindFirst,
  mockSystemLogCreate,
  mockTrackMission,
  mockAddStardust,
  mockNotifyLike,
  mockFindUserById,
} = vi.hoisted(() => ({
  mockFindPostById: vi.fn(),
  mockFindPostLike: vi.fn(),
  mockLikePost: vi.fn(),
  mockFindCommentById: vi.fn(),
  mockFindCommentLike: vi.fn(),
  mockLikeComment: vi.fn(),
  mockLikeCount: vi.fn(),
  mockLikeDeleteMany: vi.fn(),
  mockSystemLogFindFirst: vi.fn().mockResolvedValue(null),
  mockSystemLogCreate: vi.fn().mockResolvedValue({ id: 'log_1' }),
  mockTrackMission: vi.fn().mockResolvedValue(undefined),
  mockAddStardust: vi.fn().mockResolvedValue(undefined),
  mockNotifyLike: vi.fn().mockResolvedValue(undefined),
  mockFindUserById: vi.fn(),
}));

vi.mock('./posts.repository', () => ({
  findPostById: mockFindPostById,
  findPostLike: mockFindPostLike,
  likePost: mockLikePost,
  findCommentById: mockFindCommentById,
  findCommentLike: mockFindCommentLike,
  likeComment: mockLikeComment,
}));

vi.mock('../../database/prisma', () => ({
  default: {
    like: {
      count: mockLikeCount,
      deleteMany: mockLikeDeleteMany,
    },
    systemLog: {
      findFirst: mockSystemLogFindFirst,
      create: mockSystemLogCreate,
    },
  },
}));

vi.mock('../ecosystem/missions.service', () => ({
  trackMissionProgress: mockTrackMission,
}));

vi.mock('../ecosystem/stardust.service', () => ({
  addStardust: mockAddStardust,
}));

vi.mock('../notifications/notifications.service', () => ({
  notifyLike: mockNotifyLike,
}));

vi.mock('../users/user.repository', () => ({
  findById: mockFindUserById,
}));

vi.mock('../../websocket/socket.server', () => ({
  ioContext: { instance: { emit: vi.fn() } },
}));

import { likePost, unlikePost, likeComment, unlikeComment } from './posts.service';

describe('PostsService Idempotent Likes & Authoritative Counts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFindPostById.mockResolvedValue({ id: 'post_1', userId: 'author_1' });
    mockFindCommentById.mockResolvedValue({ id: 'comment_1', postId: 'post_1', userId: 'author_1' });
    mockFindUserById.mockResolvedValue({ id: 'user_1', username: 'sebas' });
  });

  it('likePost is idempotent when already liked and does not duplicate stardust/notifications', async () => {
    // First call: not liked yet
    mockFindPostLike.mockResolvedValueOnce(null);
    mockLikePost.mockResolvedValueOnce({ id: 'like_1' });
    mockLikeCount.mockResolvedValueOnce(5);

    const first = await likePost('post_1', 'user_1');
    expect(first).toEqual({ message: 'Like agregado', isLikedByMe: true, likesCount: 5 });
    expect(mockLikePost).toHaveBeenCalledTimes(1);
    expect(mockAddStardust).toHaveBeenCalledTimes(1);

    // Second call: already liked -> should NOT throw 409, should NOT award stardust again
    mockFindPostLike.mockResolvedValueOnce({ id: 'like_1' });
    mockLikeCount.mockResolvedValueOnce(5);

    const second = await likePost('post_1', 'user_1');
    expect(second).toEqual({ message: 'Like agregado', isLikedByMe: true, likesCount: 5 });
    expect(mockLikePost).toHaveBeenCalledTimes(1);
    expect(mockAddStardust).toHaveBeenCalledTimes(1);
  });

  it('likePost handles concurrent P2002 unique violation gracefully', async () => {
    mockFindPostLike.mockResolvedValueOnce(null);
    mockLikePost.mockRejectedValueOnce({ code: 'P2002' });
    mockLikeCount.mockResolvedValueOnce(3);

    const res = await likePost('post_1', 'user_1');
    expect(res).toEqual({ message: 'Like agregado', isLikedByMe: true, likesCount: 3 });
    expect(mockAddStardust).not.toHaveBeenCalled();
  });

  it('unlikePost is idempotent and returns authoritative likesCount', async () => {
    mockLikeDeleteMany.mockResolvedValueOnce({ count: 0 });
    mockLikeCount.mockResolvedValueOnce(4);

    const res = await unlikePost('post_1', 'user_1');
    expect(res).toEqual({ message: 'Like eliminado', isLikedByMe: false, likesCount: 4 });
    expect(mockLikeDeleteMany).toHaveBeenCalledWith({
      where: { userId: 'user_1', postId: 'post_1' },
    });
  });

  it('likeComment and unlikeComment are idempotent and return real likesCount', async () => {
    mockFindCommentLike.mockResolvedValueOnce(null);
    mockLikeComment.mockResolvedValueOnce({ id: 'clike_1' });
    mockLikeCount.mockResolvedValueOnce(2);

    const liked = await likeComment('comment_1', 'user_1');
    expect(liked).toEqual({ message: 'Like agregado al comentario', isLikedByMe: true, likesCount: 2 });

    mockLikeDeleteMany.mockResolvedValueOnce({ count: 1 });
    mockLikeCount.mockResolvedValueOnce(1);

    const unliked = await unlikeComment('comment_1', 'user_1');
    expect(unliked).toEqual({ message: 'Like eliminado del comentario', isLikedByMe: false, likesCount: 1 });
  });

  it('does not re-award stardust or mission progress on unlike + re-like of the same post', async () => {
    mockFindPostLike.mockResolvedValueOnce(null);
    mockLikePost.mockResolvedValueOnce({ id: 'like_2' });
    mockSystemLogFindFirst.mockResolvedValueOnce({ id: 'marker_existing' });
    mockLikeCount.mockResolvedValueOnce(6);

    const res = await likePost('post_1', 'user_1');
    expect(res).toEqual({ message: 'Like agregado', isLikedByMe: true, likesCount: 6 });
    expect(mockAddStardust).not.toHaveBeenCalled();
    expect(mockTrackMission).not.toHaveBeenCalled();
  });
});
