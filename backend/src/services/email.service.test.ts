import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { sendPasswordResetEmail } from './email.service';

describe('email.service sendPasswordResetEmail', () => {
  const originalEnv = { ...process.env };
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
    global.fetch = vi.fn();
  });

  afterEach(() => {
    process.env = originalEnv;
    global.fetch = originalFetch;
  });

  it('returns failure without calling fetch when RESEND_API_KEY is missing in production', async () => {
    process.env.NODE_ENV = 'production';
    process.env.RESEND_API_KEY = '';

    const result = await sendPasswordResetEmail({
      to: 'user@example.com',
      username: 'StarUser',
      resetUrl: 'https://www.gremioestelar.com/reset-password?token=abc',
    });

    expect(result.success).toBe(false);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('overrides onboarding@resend.dev with noreply@gremioestelar.com in production', async () => {
    process.env.NODE_ENV = 'production';
    process.env.RESEND_API_KEY = 're_test_123';
    process.env.EMAIL_FROM = 'Gremio Estelar <onboarding@resend.dev>';

    (global.fetch as any).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ id: 'email-1' }),
    });

    const result = await sendPasswordResetEmail({
      to: 'user@example.com',
      username: 'StarUser',
      resetUrl: 'https://www.gremioestelar.com/reset-password?token=abc',
    });

    expect(result).toEqual({ success: true, id: 'email-1' });
    const [, init] = (global.fetch as any).mock.calls[0];
    const body = JSON.parse(init.body);
    expect(body.from).toBe('Gremio Estelar <noreply@gremioestelar.com>');
    expect(body.to).toEqual(['user@example.com']);
    expect(body.html).toContain('<img src="https://www.gremioestelar.com/logo.png"');
    expect(body.html).toContain('alt="Gremio Estelar"');
  });

  it('respects a custom verified domain EMAIL_FROM', async () => {
    process.env.NODE_ENV = 'production';
    process.env.RESEND_API_KEY = 're_test_123';
    process.env.EMAIL_FROM = 'Soporte Gremio <soporte@gremioestelar.com>';

    (global.fetch as any).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ id: 'email-2' }),
    });

    const result = await sendPasswordResetEmail({
      to: 'user@example.com',
      username: 'StarUser',
      resetUrl: 'https://www.gremioestelar.com/reset-password?token=xyz',
    });

    expect(result).toEqual({ success: true, id: 'email-2' });
    const [, init] = (global.fetch as any).mock.calls[0];
    const body = JSON.parse(init.body);
    expect(body.from).toBe('Soporte Gremio <soporte@gremioestelar.com>');
  });

  it('returns failure error message when Resend returns HTTP 403/500', async () => {
    process.env.NODE_ENV = 'production';
    process.env.RESEND_API_KEY = 're_test_123';
    process.env.EMAIL_FROM = 'Gremio Estelar <noreply@gremioestelar.com>';

    (global.fetch as any).mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({ message: 'Domain not verified' }),
    });

    const result = await sendPasswordResetEmail({
      to: 'other@example.com',
      username: 'Other',
      resetUrl: 'https://www.gremioestelar.com/reset-password?token=def',
    });

    expect(result).toEqual({ success: false, error: 'Domain not verified' });
  });
});
