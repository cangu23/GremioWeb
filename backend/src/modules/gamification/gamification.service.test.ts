import { describe, it, expect, vi, beforeEach } from 'vitest';

const DEFAULT_ACHIEVEMENTS = [
  { id: 'ach-1', name: '100 XP', description: 'Acumula 100 XP', xpReward: 20, category: 'XP' },
  { id: 'ach-2', name: '1000 XP', description: 'Acumula 1000 XP', xpReward: 100, category: 'XP' },
  { id: 'ach-3', name: '500 XP', description: 'Acumula 500 XP', xpReward: 50, category: 'XP' },
  { id: 'ach-4', name: 'Creador de Eventos', description: 'Crea tu primer evento', xpReward: 30, category: 'EVENTOS' },
  { id: 'ach-5', name: 'Fundador de Gremio', description: 'Crea tu primer gremio', xpReward: 40, category: 'GREMIOS' },
  { id: 'ach-6', name: 'Leyenda de la Comunidad', description: 'Máxima distinción admin', xpReward: 10000, category: 'ESPECIAL' },
  { id: 'ach-7', name: 'Nivel 5', description: 'Alcanza el nivel 5', xpReward: 50, category: 'NIVEL' },
  { id: 'ach-8', name: 'Pionero de la Racha Gremial', description: 'Insignia admin', xpReward: 2500, category: 'ESPECIAL' },
  { id: 'ach-9', name: 'Primer Comentario', description: 'Primer comentario', xpReward: 15, category: 'GENERAL' },
  { id: 'ach-10', name: 'Primer Post', description: 'Primer post', xpReward: 15, category: 'GENERAL' },
  { id: 'ach-11', name: 'Primeros Pasos', description: 'Primera acción', xpReward: 10, category: 'GENERAL' },
  { id: 'ach-12', name: 'Racha Diaria', description: 'Primera recompensa diaria', xpReward: 20, category: 'GENERAL' },
  { id: 'ach-13', name: 'Sociable', description: 'Primer amigo', xpReward: 20, category: 'SOCIAL' },
];

const mockRepo = vi.hoisted(() => ({
  getUserGamificationProfile: vi.fn(),
  findAllAchievements: vi.fn(),
  findAchievementByName: vi.fn(),
  createAchievement: vi.fn(),
  findUserAchievements: vi.fn(),
  awardAchievementToUser: vi.fn(),
  addXpToUser: vi.fn(),
  setUserLevel: vi.fn(),
  getLeaderboard: vi.fn(),
}));

const mockPrisma = vi.hoisted(() => ({
  post: { count: vi.fn() },
  comment: { count: vi.fn() },
  rouletteSpin: { findMany: vi.fn(), findFirst: vi.fn() },
  dailyReward: { count: vi.fn() },
  userMissionProgress: { count: vi.fn() },
  event: { count: vi.fn() },
  eventAttendee: { count: vi.fn() },
  guild: { count: vi.fn() },
  guildMember: { count: vi.fn() },
  follow: { count: vi.fn() },
  friend: { count: vi.fn() },
  achievement: { findUnique: vi.fn() },
}));

vi.mock('./gamification.repository', () => mockRepo);
vi.mock('../notifications/notifications.service', () => ({
  notifyAchievement: vi.fn().mockResolvedValue(undefined),
  notifyLevelUp: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../database/prisma', () => ({ default: mockPrisma }));

import { checkAndAwardUserAchievements } from './gamification.service';

describe('checkAndAwardUserAchievements', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRepo.findAllAchievements.mockResolvedValue(DEFAULT_ACHIEVEMENTS);
    mockRepo.findUserAchievements.mockResolvedValue([]);
    mockRepo.awardAchievementToUser.mockImplementation(async (_userId: string, achievementId: string) => ({
      achievement: DEFAULT_ACHIEVEMENTS.find((a) => a.id === achievementId),
    }));
    mockRepo.addXpToUser.mockResolvedValue({});
    mockRepo.setUserLevel.mockResolvedValue({});

    mockPrisma.post.count.mockResolvedValue(0);
    mockPrisma.comment.count.mockResolvedValue(0);
    mockPrisma.rouletteSpin.findMany.mockResolvedValue([]);
    mockPrisma.rouletteSpin.findFirst.mockResolvedValue(null);
    mockPrisma.dailyReward.count.mockResolvedValue(1);
    mockPrisma.userMissionProgress.count.mockResolvedValue(0);
    mockPrisma.event.count.mockResolvedValue(0);
    mockPrisma.eventAttendee.count.mockResolvedValue(0);
    mockPrisma.guild.count.mockResolvedValue(0);
    mockPrisma.guildMember.count.mockResolvedValue(0);
    mockPrisma.follow.count.mockResolvedValue(0);
    mockPrisma.friend.count.mockResolvedValue(0);
  });

  it('unlocks ONLY Primeros Pasos and Racha Diaria for a Day-1 new user (no ESPECIAL or Level 5 spam)', async () => {
    mockRepo.getUserGamificationProfile.mockResolvedValue({
      id: 'user-new-1',
      username: 'nuevo',
      xp: 50,
      level: 1,
      plan: 'FREE',
      profileFrame: null,
      role: 'USER',
      vtuberProfile: null,
    });

    const unlocked = await checkAndAwardUserAchievements('user-new-1');
    const unlockedNames = unlocked.map((a) => a.name);

    expect(unlockedNames).toEqual(['Primeros Pasos', 'Racha Diaria']);
    expect(unlockedNames).not.toContain('Pionero de la Racha Gremial');
    expect(unlockedNames).not.toContain('100 XP');
    expect(unlockedNames).not.toContain('500 XP');
    expect(unlockedNames).not.toContain('1000 XP');
    expect(unlockedNames).not.toContain('Nivel 5');
    expect(mockRepo.setUserLevel).not.toHaveBeenCalled();
  });
});
