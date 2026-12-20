import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PROFILE_BG_PRESETS } from '@gremio-estelar/shared';

const { mockUserRepo, mockSocialRepo } = vi.hoisted(() => ({
  mockUserRepo: {
    findById: vi.fn(),
    findByUsername: vi.fn(),
    findByUsernameInsensitive: vi.fn(),
    getUserProfileById: vi.fn(),
  },
  mockSocialRepo: {
    getFollowersCount: vi.fn(),
    getFollowingCount: vi.fn(),
    isFollowing: vi.fn(),
  },
}));

vi.mock('../users/user.repository', () => mockUserRepo);
vi.mock('./social.repository', () => mockSocialRepo);
vi.mock('../roulette/roulette.service', () => ({
  calculateStreak: vi.fn().mockResolvedValue({ currentStreak: 0, bestStreak: 0 }),
}));
vi.mock('../notifications/notifications.service', () => ({
  notifyFollow: vi.fn(),
}));
vi.mock('../ecosystem/missions.service', () => ({
  trackMissionProgress: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../users/profile-stats.service', () => ({
  recordProfileView: vi.fn().mockResolvedValue(undefined),
}));

import { getSocialProfile } from './social.service';

describe('social.service getSocialProfile — benefit & hidden creator sanitization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUserRepo.findById.mockResolvedValue({ id: 'u1' });
    mockSocialRepo.getFollowersCount.mockResolvedValue(0);
    mockSocialRepo.getFollowingCount.mockResolvedValue(0);
    mockSocialRepo.isFollowing.mockResolvedValue(null);
  });

  it('hides unapproved/hidden VTuberProfile and its bannerUrl for downgraded USER/FREE (TeslaD case)', async () => {
    mockUserRepo.getUserProfileById.mockResolvedValue({
      id: 'u1',
      username: 'TeslaD',
      role: 'USER',
      plan: 'FREE',
      password: 'secret',
      bannerUrl: null,
      avatarUrl: 'https://cdn.example.com/avatar.png',
      profileBg: null,
      profileTheme: null,
      profileParticles: null,
      profileFrame: null,
      vtuberProfile: {
        id: 'vp1',
        isApproved: false,
        isHidden: true,
        isVerified: false,
        bannerUrl: 'https://cdn.example.com/legacy-banner.png',
        avatarUrl: 'https://cdn.example.com/legacy-avatar.png',
      },
      streamerProfile: null,
    });

    const result: any = await getSocialProfile('u1');
    expect(result.vtuberProfile).toBeNull();
    expect(result.streamerProfile).toBeNull();
    expect(result.bannerUrl).toBeNull();
    expect(result.avatarUrl).toBe('https://cdn.example.com/avatar.png');
  });

  it('strips expired plan cosmetics for FREE user without deleting DB data', async () => {
    const novaBg = PROFILE_BG_PRESETS.find((p) => p.id === 'cyber')!.value;
    mockUserRepo.getUserProfileById.mockResolvedValue({
      id: 'u1',
      username: 'exStellar',
      role: 'USER',
      plan: 'FREE',
      password: 'secret',
      bannerUrl: 'https://cdn.example.com/banner.png',
      avatarUrl: 'https://cdn.example.com/avatar.gif',
      profileBg: novaBg,
      profileTheme: 'NEBULA',
      profileParticles: 'COSMIC',
      profileFrame: 'PLAN',
      vtuberProfile: null,
      streamerProfile: null,
    });

    const result: any = await getSocialProfile('u1');
    expect(result.bannerUrl).toBeNull();
    expect(result.avatarUrl).toBeNull();
    expect(result.profileBg).toBeNull();
    expect(result.profileTheme).toBeNull();
    expect(result.profileParticles).toBeNull();
    expect(result.profileFrame).toBeNull();
  });

  it('allows ASTRO static bannerUrl but strips GIF bannerUrl (NOVA+)', async () => {
    mockUserRepo.getUserProfileById.mockResolvedValue({
      id: 'u1',
      username: 'astroUser',
      role: 'USER',
      plan: 'ASTRO',
      password: 'secret',
      bannerUrl: 'https://cdn.example.com/banner.gif',
      avatarUrl: 'https://cdn.example.com/avatar.gif',
      profileBg: null,
      profileTheme: 'CYBER',
      profileParticles: 'COSMIC',
      profileFrame: 'PLAN',
      vtuberProfile: null,
      streamerProfile: null,
    });

    const resultGif: any = await getSocialProfile('u1');
    expect(resultGif.bannerUrl).toBeNull();
    expect(resultGif.avatarUrl).toBe('https://cdn.example.com/avatar.gif');
    expect(resultGif.profileTheme).toBe('CYBER');
    expect(resultGif.profileParticles).toBeNull();
    expect(resultGif.profileFrame).toBe('PLAN');

    mockUserRepo.getUserProfileById.mockResolvedValue({
      id: 'u1',
      username: 'astroUser',
      role: 'USER',
      plan: 'ASTRO',
      password: 'secret',
      bannerUrl: 'https://cdn.example.com/banner.png',
      avatarUrl: 'https://cdn.example.com/avatar.png',
      profileBg: null,
      profileTheme: 'CYBER',
      profileParticles: null,
      profileFrame: 'PLAN',
      vtuberProfile: null,
      streamerProfile: null,
    });

    const resultStatic: any = await getSocialProfile('u1');
    expect(resultStatic.bannerUrl).toBe('https://cdn.example.com/banner.png');
  });

  it('keeps approved visible VTuberProfile and static banner for VTUBER role', async () => {
    mockUserRepo.getUserProfileById.mockResolvedValue({
      id: 'u1',
      username: 'realVtuber',
      role: 'VTUBER,USER',
      plan: 'FREE',
      password: 'secret',
      bannerUrl: null,
      avatarUrl: 'https://cdn.example.com/avatar.png',
      profileBg: null,
      profileTheme: null,
      profileParticles: null,
      profileFrame: null,
      vtuberProfile: {
        id: 'vp2',
        isApproved: true,
        isHidden: false,
        isVerified: true,
        bannerUrl: 'https://cdn.example.com/vtuber-banner.png',
        avatarUrl: 'https://cdn.example.com/vtuber-avatar.png',
      },
      streamerProfile: null,
    });

    const result: any = await getSocialProfile('u1');
    expect(result.vtuberProfile).not.toBeNull();
    expect(result.vtuberProfile.bannerUrl).toBe('https://cdn.example.com/vtuber-banner.png');
  });

  it('strips sensitive private PII fields from public social profile', async () => {
    mockUserRepo.getUserProfileById.mockResolvedValue({
      id: 'u1',
      username: 'privateUser',
      email: 'secret@example.com',
      password: 'hashed-password',
      resetPasswordToken: 'reset-tok',
      resetPasswordExpires: new Date(),
      provider: 'EMAIL',
      stardust: 99999,
      status: 'ACTIVE',
      role: 'USER',
      plan: 'FREE',
      vtuberProfile: null,
      streamerProfile: null,
    });

    const result: any = await getSocialProfile('u1');
    expect(result.password).toBeUndefined();
    expect(result.email).toBeUndefined();
    expect(result.resetPasswordToken).toBeUndefined();
    expect(result.resetPasswordExpires).toBeUndefined();
    expect(result.provider).toBeUndefined();
    expect(result.stardust).toBeUndefined();
    expect(result.status).toBeUndefined();
  });
});
