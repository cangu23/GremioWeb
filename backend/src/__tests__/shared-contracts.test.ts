import { describe, it, expect } from 'vitest';
import {
  hasAnyRole,
  parseUserRoles,
  getPrimaryRole,
  isStaffRole,
  Role,
  isNewUser,
  NEW_USER_THRESHOLD_DAYS,
} from '@gremio-estelar/shared';
import {
  getEffectivePlan,
  planMeetsOrExceeds,
  getXpMultiplier,
  getPlanLabel,
  canUseBannerImage,
  canUseAvatarGif,
  canUseBannerGif,
  canUseProfileParticles,
  canChangeDisplayName,
  canUseProfileBg,
  getRequiredPlanForProfileBg,
  isAnimatedImageUrl,
  PROFILE_BG_DEFAULT,
  PROFILE_BG_PRESETS,
} from '@gremio-estelar/shared/plans';

describe('Shared Security & Role Contracts', () => {
  describe('parseUserRoles', () => {
    it('should default to USER when role is null, undefined, or empty', () => {
      expect(parseUserRoles(null)).toEqual(['USER']);
      expect(parseUserRoles(undefined)).toEqual(['USER']);
      expect(parseUserRoles('')).toEqual(['USER']);
      expect(parseUserRoles('   ')).toEqual(['USER']);
    });

    it('should parse single and comma-separated roles with trimming and uppercase', () => {
      expect(parseUserRoles('vtuber')).toEqual(['VTUBER']);
      expect(parseUserRoles('user, vtuber , artist')).toEqual(['USER', 'VTUBER', 'ARTIST']);
    });
  });

  describe('hasAnyRole', () => {
    it('should return true when user possesses a target role', () => {
      expect(hasAnyRole('VTUBER', ['VTUBER'])).toBe(true);
      expect(hasAnyRole('USER,STREAMER', ['STREAMER', 'ARTIST'])).toBe(true);
    });

    it('should return false when user lacks the required target roles', () => {
      expect(hasAnyRole('USER', ['VTUBER', 'STREAMER'])).toBe(false);
      expect(hasAnyRole(null, ['ADMIN'])).toBe(false);
    });

    it('should grant God-Mode bypass to ADMIN, OWNER, and SYSADMIN', () => {
      expect(hasAnyRole('ADMIN', ['VTUBER'])).toBe(true);
      expect(hasAnyRole('OWNER', ['STREAMER', 'ARTIST'])).toBe(true);
      expect(hasAnyRole('SYSADMIN', ['MAID'])).toBe(true);
      expect(hasAnyRole('USER,ADMIN', ['ANY_SPECIAL_PERMISSION'])).toBe(true);
    });
  });

  describe('getPrimaryRole', () => {
    it('should prioritize highest ranking role in hierarchy', () => {
      expect(getPrimaryRole('USER,VTUBER,ADMIN')).toBe('ADMIN');
      expect(getPrimaryRole('USER,OWNER,SYSADMIN')).toBe('OWNER');
      expect(getPrimaryRole('USER,VTUBER')).toBe('VTUBER');
      expect(getPrimaryRole('USER')).toBe('USER');
    });

    it('should honor displayedRole if the user actually holds it', () => {
      expect(getPrimaryRole('USER,VTUBER', 'VTUBER')).toBe('VTUBER');
      // If user does not hold displayedRole, it falls back to hierarchy
      expect(getPrimaryRole('USER,VTUBER', 'OWNER')).toBe('VTUBER');
    });
  });

  describe('isStaffRole', () => {
    it('should return true for all staff and admin positions', () => {
      const staffList = ['ADMIN', 'MODERATOR', 'STAFF', 'MOD', 'HELPER', 'OWNER', 'SYSADMIN'];
      for (const role of staffList) {
        expect(isStaffRole(role)).toBe(true);
      }
      expect(isStaffRole('USER,MODERATOR')).toBe(true);
    });

    it('should return false for non-staff roles', () => {
      expect(isStaffRole('USER')).toBe(false);
      expect(isStaffRole('VTUBER')).toBe(false);
      expect(isStaffRole('STREAMER,ARTIST')).toBe(false);
      expect(isStaffRole(null)).toBe(false);
    });
  });
});

describe('Shared Plan & Economy Contracts', () => {
  describe('getEffectivePlan', () => {
    it('should grant STELLAR to staff members regardless of base plan', () => {
      expect(getEffectivePlan('FREE', 'ADMIN')).toBe('STELLAR');
      expect(getEffectivePlan('FREE', 'MODERATOR')).toBe('STELLAR');
      expect(getEffectivePlan(null, 'OWNER')).toBe('STELLAR');
    });

    it('should elevate plan for legacy or assigned VIP roles', () => {
      expect(getEffectivePlan('FREE', 'VIP_STELLAR')).toBe('STELLAR');
      expect(getEffectivePlan('FREE', 'VIP_NOVA')).toBe('NOVA');
      expect(getEffectivePlan('FREE', 'VIP_ASTRO')).toBe('ASTRO');
    });

    it('should retain purchased plan for regular creators and users', () => {
      expect(getEffectivePlan('NOVA', 'USER')).toBe('NOVA');
      expect(getEffectivePlan('ASTRO', 'VTUBER')).toBe('ASTRO');
      expect(getEffectivePlan(null, 'USER')).toBe('FREE');
    });
  });

  describe('planMeetsOrExceeds', () => {
    it('should correctly validate tier hierarchy (FREE < ASTRO < NOVA < STELLAR)', () => {
      expect(planMeetsOrExceeds('STELLAR', 'USER', 'NOVA')).toBe(true);
      expect(planMeetsOrExceeds('NOVA', 'USER', 'NOVA')).toBe(true);
      expect(planMeetsOrExceeds('ASTRO', 'USER', 'NOVA')).toBe(false);
      expect(planMeetsOrExceeds('FREE', 'ADMIN', 'STELLAR')).toBe(true);
    });
  });

  describe('getXpMultiplier', () => {
    it('should return the correct multiplier according to effective plan', () => {
      expect(getXpMultiplier('STELLAR', 'USER')).toBe(3);
      expect(getXpMultiplier('NOVA', 'USER')).toBe(2);
      expect(getXpMultiplier('ASTRO', 'USER')).toBe(1.5);
      expect(getXpMultiplier('FREE', 'USER')).toBe(1);
      // Staff gets STELLAR 3x bonus
      expect(getXpMultiplier('FREE', 'STAFF')).toBe(3);
    });
  });

  describe('getPlanLabel', () => {
    it('should return readable badge label', () => {
      expect(getPlanLabel('STELLAR')).toBe('Stellar Elite');
      expect(getPlanLabel('NOVA')).toBe('Nova Pro');
      expect(getPlanLabel('ASTRO')).toBe('Astro');
      expect(getPlanLabel('FREE')).toBe('Explorer (Gratis)');
    });
  });

  describe('canUseBannerImage', () => {
    it('should return false for regular FREE users without creator or staff roles', () => {
      expect(canUseBannerImage('FREE', 'USER')).toBe(false);
      expect(canUseBannerImage(null, 'USER')).toBe(false);
    });

    it('should return true for users with premium plans (ASTRO, NOVA, STELLAR)', () => {
      expect(canUseBannerImage('ASTRO', 'USER')).toBe(true);
      expect(canUseBannerImage('NOVA', 'USER')).toBe(true);
      expect(canUseBannerImage('STELLAR', 'USER')).toBe(true);
    });

    it('should return true for creators and staff regardless of plan', () => {
      expect(canUseBannerImage('FREE', 'VTUBER')).toBe(true);
      expect(canUseBannerImage('FREE', 'STREAMER')).toBe(true);
      expect(canUseBannerImage('FREE', 'MAID')).toBe(true);
      expect(canUseBannerImage('FREE', 'ADMIN')).toBe(true);
      expect(canUseBannerImage('FREE', 'MODERATOR')).toBe(true);
    });
  });

  describe('isNewUser', () => {
    it('should return false for missing, null, or invalid dates', () => {
      expect(isNewUser(null)).toBe(false);
      expect(isNewUser(undefined)).toBe(false);
      expect(isNewUser('invalid-date')).toBe(false);
    });

    it('should return true for accounts created within the default 7 days', () => {
      const now = new Date();
      expect(isNewUser(now)).toBe(true);

      const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
      expect(isNewUser(threeDaysAgo)).toBe(true);

      const sixDaysAgo = new Date(Date.now() - 6 * 24 * 60 * 60 * 1000);
      expect(isNewUser(sixDaysAgo.toISOString())).toBe(true);
    });

    it('should automatically return false (expire badge) once older than threshold', () => {
      const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
      expect(isNewUser(eightDaysAgo)).toBe(false);

      const oneMonthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      expect(isNewUser(oneMonthAgo.toISOString())).toBe(false);
    });

    it('should respect custom threshold days when provided', () => {
      const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
      expect(isNewUser(fiveDaysAgo, 3)).toBe(false);
      expect(isNewUser(fiveDaysAgo, 10)).toBe(true);
    });
  });

  describe('Profile Customization & GIF Benefit Gates', () => {
    it('detects animated image URLs accurately', () => {
      expect(isAnimatedImageUrl('https://cdn.example.com/avatar.gif')).toBe(true);
      expect(isAnimatedImageUrl('https://cdn.example.com/banner.GIF?v=2')).toBe(true);
      expect(isAnimatedImageUrl('data:image/gif;base64,R0lGODlh')).toBe(true);
      expect(isAnimatedImageUrl('https://cdn.example.com/avatar.webp')).toBe(false);
      expect(isAnimatedImageUrl('')).toBe(false);
    });

    it('gates avatar GIFs to ASTRO+ and banner GIFs to NOVA+', () => {
      expect(canUseAvatarGif('FREE', 'USER')).toBe(false);
      expect(canUseAvatarGif('ASTRO', 'USER')).toBe(true);
      expect(canUseBannerGif('FREE', 'USER')).toBe(false);
      expect(canUseBannerGif('ASTRO', 'USER')).toBe(false);
      expect(canUseBannerGif('NOVA', 'USER')).toBe(true);
      expect(canUseBannerGif('FREE', 'ADMIN')).toBe(true);
    });

    it('gates cosmic particles to STELLAR only', () => {
      expect(canUseProfileParticles('FREE', 'USER')).toBe(false);
      expect(canUseProfileParticles('ASTRO', 'USER')).toBe(false);
      expect(canUseProfileParticles('NOVA', 'USER')).toBe(false);
      expect(canUseProfileParticles('STELLAR', 'USER')).toBe(true);
      expect(canUseProfileParticles('FREE', 'STAFF')).toBe(true);
    });

    it('gates displayName changes to ASTRO+ or staff', () => {
      expect(canChangeDisplayName('FREE', 'USER')).toBe(false);
      expect(canChangeDisplayName('FREE', 'VTUBER')).toBe(false);
      expect(canChangeDisplayName('ASTRO', 'USER')).toBe(true);
      expect(canChangeDisplayName('FREE', 'MOD')).toBe(true);
    });

    it('validates profileBg tiers and rejects arbitrary/unowned presets', () => {
      const cyber = PROFILE_BG_PRESETS.find((p) => p.id === 'cyber')!;
      const imperial = PROFILE_BG_PRESETS.find((p) => p.id === 'imperial')!;

      expect(getRequiredPlanForProfileBg(PROFILE_BG_DEFAULT)).toBe('FREE');
      expect(getRequiredPlanForProfileBg(cyber.value)).toBe('NOVA');
      expect(getRequiredPlanForProfileBg(imperial.value)).toBe('STELLAR');
      expect(getRequiredPlanForProfileBg('linear-gradient(red, blue)')).toBeNull();

      expect(canUseProfileBg('FREE', 'USER', cyber.value)).toBe(false);
      expect(canUseProfileBg('ASTRO', 'USER', cyber.value)).toBe(false);
      expect(canUseProfileBg('NOVA', 'USER', cyber.value)).toBe(true);
      expect(canUseProfileBg('NOVA', 'USER', imperial.value)).toBe(false);
      expect(canUseProfileBg('STELLAR', 'USER', imperial.value)).toBe(true);
      expect(canUseProfileBg('STELLAR', 'USER', 'linear-gradient(red, blue)')).toBe(false);
    });
  });
});

