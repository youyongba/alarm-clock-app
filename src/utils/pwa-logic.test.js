import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolvePWADisplayMode,
  detectInstallPlatform,
  shouldShowBootSplash,
  MOBILE_PWA_MANIFEST,
} from './pwa-logic.js';

test('resolvePWADisplayMode detects fullscreen, iOS standalone, and browser modes', () => {
  assert.deepEqual(
    resolvePWADisplayMode({ matchMediaFullscreen: true }),
    { isInstalled: true, isFullscreen: true, displayMode: 'fullscreen' }
  );

  assert.deepEqual(
    resolvePWADisplayMode({ navigatorStandalone: true }),
    { isInstalled: true, isFullscreen: true, displayMode: 'standalone' }
  );

  assert.deepEqual(
    resolvePWADisplayMode({}),
    { isInstalled: false, isFullscreen: false, displayMode: 'browser' }
  );
});

test('detectInstallPlatform identifies iOS, Android, and desktop user agents', () => {
  assert.deepEqual(detectInstallPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'), {
    isIOS: true,
    isAndroid: false,
    platform: 'ios',
  });
  assert.deepEqual(detectInstallPlatform('Mozilla/5.0 (Linux; Android 15; Pixel 9)'), {
    isIOS: false,
    isAndroid: true,
    platform: 'android',
  });
  assert.deepEqual(detectInstallPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X)'), {
    isIOS: false,
    isAndroid: false,
    platform: 'desktop',
  });
});

test('shouldShowBootSplash respects noSplash query flag and alreadyShown state', () => {
  assert.equal(shouldShowBootSplash({ search: '', alreadyShown: false }), true);
  assert.equal(shouldShowBootSplash({ search: '?noSplash=1', alreadyShown: false }), false);
  assert.equal(shouldShowBootSplash({ search: '', alreadyShown: true }), false);
});

test('MOBILE_PWA_MANIFEST satisfies PWA fullscreen, short_name, and maskable icon standards', () => {
  assert.equal(MOBILE_PWA_MANIFEST.display, 'fullscreen');
  assert.ok(MOBILE_PWA_MANIFEST.display_override.includes('fullscreen'));
  assert.ok(MOBILE_PWA_MANIFEST.display_override.includes('standalone'));
  assert.equal(MOBILE_PWA_MANIFEST.start_url, '/');
  assert.equal(MOBILE_PWA_MANIFEST.scope, '/');
  assert.ok(MOBILE_PWA_MANIFEST.short_name.length <= 12);

  const anyIcons = MOBILE_PWA_MANIFEST.icons.filter((i) => i.purpose === 'any');
  const maskableIcons = MOBILE_PWA_MANIFEST.icons.filter((i) => i.purpose === 'maskable');
  assert.ok(anyIcons.some((i) => i.sizes === '192x192'));
  assert.ok(anyIcons.some((i) => i.sizes === '512x512'));
  assert.ok(maskableIcons.some((i) => i.sizes === '512x512'));
  assert.ok(MOBILE_PWA_MANIFEST.icons.every((i) => i.purpose !== 'any maskable'));
});
