import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PROFILE_BG_PRESETS } from '@gremio-estelar/shared';

const {
  mockFindById,
  mockUpdateUserProfile,
} = vi.hoisted(() => ({
  mockFindById: vi.fn(),
  mockUpdateUserProfile: vi.fn(),
}));

vi.mock('./user.repository', () => ({
  findById: mockFindById,
  findByUsername: vi.fn(),
  updateUserProfile: mockUpdateUserProfile,
  getUserProfileById: vi.fn(),
}));

vi.mock('../subscriptions/platform-subscriptions.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../subscriptions/platform-subscriptions.service')>();
  return {
    ...actual,
    getMyPlatformPlan: vi.fn(),
  };
});

vi.mock('../ecosystem/missions.service', () => ({
  trackMissionProgress: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../referrals/referral.service', () => ({
  validatePendingReferralOnInscription: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../auth/authenticate', () => ({
  invalidateUserAuthCache: vi.fn(),
}));

import { updateMe } from './user.service';

describe('UserService.updateMe Benefit Enforcement', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateUserProfile.mockImplementation(async (_id, data) => ({
      id: 'u1',
      username: 'tester',
      email: 't@example.com',
      role: 'USER',
      plan: 'FREE',
      ...data,
    }));
  });

  it('rejects animated GIF avatar for FREE user', async () => {
    mockFindById.mockResolvedValue({
      id: 'u1',
      username: 'tester',
      role: 'USER',
      plan: 'FREE',
      avatarUrl: 'https://cdn.example.com/old.webp',
    });

    await expect(
      updateMe('u1', { avatarUrl: 'https://cdn.example.com/new.gif' })
    ).rejects.toThrow(/avatares animados/i);
  });

  it('allows animated GIF avatar for ASTRO user', async () => {
    mockFindById.mockResolvedValue({
      id: 'u1',
      username: 'tester',
      role: 'USER',
      plan: 'ASTRO',
      avatarUrl: 'https://cdn.example.com/old.webp',
    });

    await expect(
      updateMe('u1', { avatarUrl: 'https://cdn.example.com/new.gif' })
    ).resolves.toBeTruthy();
  });

  it('rejects animated GIF banner for ASTRO user, allows for NOVA user', async () => {
    mockFindById.mockResolvedValue({
      id: 'u1',
      username: 'tester',
      role: 'USER',
      plan: 'ASTRO',
      bannerUrl: null,
    });

    await expect(
      updateMe('u1', { bannerUrl: 'https://cdn.example.com/banner.gif' })
    ).rejects.toThrow(/banners animados/i);

    mockFindById.mockResolvedValue({
      id: 'u1',
      username: 'tester',
      role: 'USER',
      plan: 'NOVA',
      bannerUrl: null,
    });

    await expect(
      updateMe('u1', { bannerUrl: 'https://cdn.example.com/banner.gif' })
    ).resolves.toBeTruthy();
  });

  it('rejects STELLAR card canvas for NOVA user', async () => {
    const imperial = PROFILE_BG_PRESETS.find((p) => p.id === 'imperial')!;
    mockFindById.mockResolvedValue({
      id: 'u1',
      username: 'tester',
      role: 'USER',
      plan: 'NOVA',
      profileBg: null,
    });

    await expect(
      updateMe('u1', { profileBg: imperial.value })
    ).rejects.toThrow(/Stellar Elite/i);
  });

  it('rejects cosmic particles for NOVA user, allows for STELLAR user', async () => {
    mockFindById.mockResolvedValue({
      id: 'u1',
      username: 'tester',
      role: 'USER',
      plan: 'NOVA',
      profileParticles: 'OFF',
    });

    await expect(
      updateMe('u1', { profileParticles: 'COSMIC' })
    ).rejects.toThrow(/partículas cósmicas/i);

    mockFindById.mockResolvedValue({
      id: 'u1',
      username: 'tester',
      role: 'USER',
      plan: 'STELLAR',
      profileParticles: 'OFF',
    });

    await expect(
      updateMe('u1', { profileParticles: 'COSMIC' })
    ).resolves.toBeTruthy();
  });

  it('rejects custom uploaded profile audio for FREE user', async () => {
    mockFindById.mockResolvedValue({
      id: 'u1',
      username: 'tester',
      role: 'USER',
      plan: 'FREE',
      profileMusic: null,
    });

    await expect(
      updateMe('u1', { profileMusic: '/uploads/audio/audio-u1-123.mp3' })
    ).rejects.toThrow(/audio personalizado/i);
  });

  it('allows custom uploaded profile audio for ASTRO user and VTuber', async () => {
    mockFindById.mockResolvedValue({
      id: 'u1',
      username: 'tester',
      role: 'USER',
      plan: 'ASTRO',
      profileMusic: null,
    });
    await expect(
      updateMe('u1', { profileMusic: '/uploads/audio/audio-u1-123.mp3' })
    ).resolves.toBeTruthy();

    mockFindById.mockResolvedValue({
      id: 'u2',
      username: 'vt',
      role: 'VTUBER',
      plan: 'FREE',
      profileMusic: null,
    });
    await expect(
      updateMe('u2', { profileMusic: 'https://res.cloudinary.com/demo/video/upload/v1/gremio-estelar/profile-audio/clip.mp3' })
    ).resolves.toBeTruthy();
  });

  it('rejects arbitrary external URL for profileMusic', async () => {
    mockFindById.mockResolvedValue({
      id: 'u1',
      username: 'tester',
      role: 'VTUBER',
      plan: 'FREE',
      profileMusic: null,
    });

    await expect(
      updateMe('u1', { profileMusic: 'https://evil.example.com/track.mp3' })
    ).rejects.toThrow(/Spotify o audios cortos/i);
  });

  it('allows custom #title= fragment on uploaded audio and Spotify links', async () => {
    mockFindById.mockResolvedValue({
      id: 'u1',
      username: 'tester',
      role: 'VTUBER',
      plan: 'FREE',
      profileMusic: null,
    });

    await expect(
      updateMe('u1', { profileMusic: '/uploads/audio/audio-u1-123.mp3#title=Intro%20Guren' })
    ).resolves.toBeTruthy();

    await expect(
      updateMe('u1', { profileMusic: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC#title=Mi%20Tema' })
    ).resolves.toBeTruthy();
  });
});
