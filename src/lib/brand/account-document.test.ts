import { describe, expect, it } from 'vitest';
import {
  PLATFORM_FAVICON,
  PLATFORM_TITLE,
  resolveAccountDocumentBranding,
} from './account-document';

describe('resolveAccountDocumentBranding', () => {
  it('keeps the platform brand for a personal account', () => {
    expect(
      resolveAccountDocumentBranding({
        accountName: 'Miguel Medina',
        profileName: 'Miguel Medina',
        logoUrl: null,
      }),
    ).toEqual({
      brandName: '737 Agency',
      title: PLATFORM_TITLE,
      faviconHref: PLATFORM_FAVICON,
    });
    expect(PLATFORM_TITLE).toBe('737 Agency · CRM');
  });

  it('uses a custom account name and an inline monogram when there is no logo', () => {
    const branding = resolveAccountDocumentBranding({
      accountName: 'Clínica Vital',
      profileName: 'Dra. Valeria Ortiz',
      logoUrl: null,
    });

    expect(branding.brandName).toBe('Clínica Vital');
    expect(branding.title).toBe('Clínica Vital · CRM');
    expect(branding.faviconHref).toMatch(/^data:image\/svg\+xml,/);
    expect(branding.faviconType).toBe('image/svg+xml');
    expect(decodeURIComponent(branding.faviconHref)).toContain('>C</text>');
  });

  it('uses the uploaded logo and account name even when the name matches the user', () => {
    const branding = resolveAccountDocumentBranding({
      accountName: 'Miguel Medina',
      profileName: 'Miguel Medina',
      logoUrl: 'https://cdn.example.test/logo.png',
    });

    expect(branding.title).toBe('Miguel Medina · CRM');
    expect(branding.faviconHref).toBe('https://cdn.example.test/logo.png');
    expect(branding.faviconType).toBeUndefined();
  });

  it('escapes the monogram initial before embedding it in the SVG', () => {
    const branding = resolveAccountDocumentBranding({
      accountName: '<&>',
      profileName: 'Someone Else',
      logoUrl: null,
    });

    expect(decodeURIComponent(branding.faviconHref)).toContain('&lt;');
    expect(decodeURIComponent(branding.faviconHref)).not.toContain('><&>');
  });

  it('falls back to the platform brand when there is no account context', () => {
    expect(
      resolveAccountDocumentBranding({
        accountName: null,
        profileName: null,
        logoUrl: null,
      }).title,
    ).toBe(PLATFORM_TITLE);
  });
});
