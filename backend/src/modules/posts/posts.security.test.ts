import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockRepo = vi.hoisted(() => ({
  createPost: vi.fn(),
  findPostById: vi.fn(),
  createComment: vi.fn(),
  findRecentPostsForAlgorithmicFeed: vi.fn(),
  findOrCreateHashtag: vi.fn(),
  linkPostToHashtag: vi.fn(),
  createMention: vi.fn(),
}));

const mockUserRepo = vi.hoisted(() => ({
  findById: vi.fn(),
}));

const mockSocialRepo = vi.hoisted(() => ({
  getFollowing: vi.fn().mockResolvedValue([]),
}));

const mockPrisma = vi.hoisted(() => ({
  post: { count: vi.fn().mockResolvedValue(0) },
  like: { findMany: vi.fn().mockResolvedValue([]) },
  postReaction: { groupBy: vi.fn().mockResolvedValue([]), findMany: vi.fn().mockResolvedValue([]) },
  stardustTransaction: { count: vi.fn().mockResolvedValue(0) },
}));

vi.mock('./posts.repository', () => mockRepo);
vi.mock('../users/user.repository', () => mockUserRepo);
vi.mock('../social/social.repository', () => mockSocialRepo);
vi.mock('../notifications/notifications.service', () => ({
  notifyMention: vi.fn().mockResolvedValue(undefined),
  notifyComment: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../admin/admin.repository', () => ({
  createAdminLog: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../ecosystem/missions.service', () => ({
  trackMissionProgress: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../ecosystem/stardust.service', () => ({
  addStardust: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../websocket/socket.server', () => ({
  ioContext: { instance: { emit: vi.fn() } },
}));
vi.mock('../../database/prisma', () => ({ default: mockPrisma }));

import { createPost, createComment, getAlgorithmicFeed } from './posts.service';

describe('PostsService security & pagination', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUserRepo.findById.mockResolvedValue({ id: 'u1', username: 'alice', plan: 'FREE', role: 'USER' });
    mockRepo.findPostById.mockResolvedValue({
      id: 'p1',
      userId: 'u2',
      content: 'hello',
      mediaUrl: null,
      isPinned: false,
      isPoll: false,
      pollData: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      user: { id: 'u2', username: 'bob', role: 'USER' },
      _count: { comments: 0, likes: 0 },
      hashtags: [],
      mentions: [],
    });
  });

  it('rejects unsafe javascript: mediaUrl on createPost', async () => {
    await expect(
      createPost({ content: 'test', mediaUrl: 'javascript:alert(1)' } as any, 'u1')
    ).rejects.toThrow('URL de imagen inválida');
    expect(mockRepo.createPost).not.toHaveBeenCalled();
  });

  it('rejects GIF post media for FREE users', async () => {
    await expect(
      createPost({ content: 'gif', mediaUrl: 'https://cdn.example.com/anim.gif' } as any, 'u1')
    ).rejects.toThrow('Plan Astro');
  });

  it('allows image-only comment with undefined/empty content and sanitizes it', async () => {
    mockRepo.createComment.mockResolvedValue({
      id: 'c1',
      content: '',
      mediaUrl: 'https://cdn.example.com/img.png',
      createdAt: new Date(),
      userId: 'u1',
      postId: 'p1',
    });

    const result = await createComment('p1', { mediaUrl: 'https://cdn.example.com/img.png' } as any, 'u1');
    expect(mockRepo.createComment).toHaveBeenCalledWith({
      content: '',
      mediaUrl: 'https://cdn.example.com/img.png',
      postId: 'p1',
      userId: 'u1',
    });
    expect(result.id).toBe('c1');
  });

  it('paginates getAlgorithmicFeed without duplicating items across pages', async () => {
    const now = Date.now();
    const candidates = Array.from({ length: 6 }, (_, i) => ({
      id: `post-${i}`,
      userId: 'u2',
      content: `Post ${i}`,
      mediaUrl: null,
      isPinned: false,
      isPoll: false,
      pollData: null,
      createdAt: new Date(now - i * 3600_000),
      updatedAt: new Date(now - i * 3600_000),
      user: { id: 'u2', username: 'bob', role: 'USER' },
      _count: { comments: 0, likes: 0 },
      hashtags: [],
      mentions: [],
    }));
    mockRepo.findRecentPostsForAlgorithmicFeed.mockResolvedValue(candidates);

    const page1 = await getAlgorithmicFeed(undefined, 1, 2);
    const page2 = await getAlgorithmicFeed(undefined, 2, 2);
    const p1Ids = page1.map((p) => p.id);
    const p2Ids = page2.map((p) => p.id);

    expect(p1Ids).toHaveLength(2);
    expect(p2Ids).toHaveLength(2);
    expect(p1Ids.some((id) => p2Ids.includes(id))).toBe(false);
  });
});
