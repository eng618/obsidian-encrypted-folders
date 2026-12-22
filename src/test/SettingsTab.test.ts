import { App } from 'obsidian';

import type EncryptedFoldersPlugin from '../../main';
import { DEFAULT_SETTINGS } from '../models/Settings';
import { EncryptedFoldersSettingTab } from '../ui/settings/SettingsTab';

test.each([
  ['maxPasswordAttempts', 0, 1],
  ['maxPasswordAttempts', 'bad', 5],
  ['autoLockIdleMinutes', -1, 0],
  ['autoLockWarningSeconds', 3.7, 3],
  ['autoLockOnBackground', true, true],
  ['debugLogging', true, true],
  ['telemetryEnabled', false, false],
] as const)('persists the validated %s control', async (key, value, expected) => {
  const saveSettings = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const tab = new EncryptedFoldersSettingTab(new App(), {
    settings: { ...DEFAULT_SETTINGS },
    saveSettings,
  } as unknown as EncryptedFoldersPlugin);
  await tab.setControlValue(key, value);
  expect(tab.getControlValue(key)).toBe(expected);
  expect(saveSettings).toHaveBeenCalledOnce();
});
