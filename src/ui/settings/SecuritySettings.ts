import type { Setting, SettingDefinitionItem } from 'obsidian';

import type EncryptedFoldersPlugin from '../../../main';
import { plaintextLabel } from '../../models/FolderStatus';
export function securitySettings(
  plugin: EncryptedFoldersPlugin,
  actions: { lockAllFolders: () => void; runEncryptedFolderScan: () => void },
): SettingDefinitionItem[] {
  return [
    {
      name: 'Security actions',
      desc: 'Immediately lock all currently unlocked folders.',
      action: () => {
        void actions.lockAllFolders();
      },
    },
    {
      name: 'Active session',
      desc: 'Any folders unlocked in this session will be listed here.',
      render: (setting: Setting) => {
        const unlocked = plugin.folderService.getUnlockedFolderPaths();
        const pending = plugin.folderService.getFoldersWithPlaintext();
        const lines = unlocked.length ? [`Unlocked: ${unlocked.join(', ')}`] : [];
        for (const { path, count } of pending) {
          lines.push(`⚠ ${path} — ${plaintextLabel(count)}`);
        }
        if (pending.length) lines.push('Right-click or long-press each flagged folder to encrypt the remaining files.');
        setting.setDesc(lines.join('\n') || 'No folders are currently unlocked.');
      },
    },
    {
      name: 'Auto-lock behavior',
      desc: 'Background locking applies to every unlocked folder. Inactivity locking is tracked per unlocked folder and is refreshed when you open, edit, or otherwise work inside that folder.',
    },
    {
      name: 'Lock on background',
      desc: 'Lock all unlocked folders when Obsidian moves to the background. Enabled by default for sync safety, especially on mobile.',
      control: {
        type: 'toggle',
        key: 'autoLockOnBackground',
        defaultValue: true,
      },
    },
    {
      name: 'Lock after inactivity',
      desc: 'Lock each unlocked folder after this many minutes without activity in that folder. The default is 5 minutes. Set to 0 to disable this safeguard.',
      control: {
        type: 'number',
        key: 'autoLockIdleMinutes',
        defaultValue: 5,
        min: 0,
        step: 1,
      },
    },
    {
      name: 'Warn before inactivity lock',
      desc: 'Show a notice this many seconds before the next inactive folder locks. Set to 0 to disable.',
      control: {
        type: 'number',
        key: 'autoLockWarningSeconds',
        defaultValue: 60,
        min: 0,
        step: 1,
      },
    },
    {
      name: 'Max password attempts',
      desc: 'Number of failed password attempts before applying exponential backoff.',
      control: {
        type: 'number',
        key: 'maxPasswordAttempts',
        defaultValue: 5,
        min: 1,
        step: 1,
      },
    },
    {
      name: 'Sync diagnostics',
      desc: 'Enable debug logs for cross-device sync detection, migration, and lock state transitions.',
      control: {
        type: 'toggle',
        key: 'debugLogging',
        defaultValue: false,
      },
    },
    {
      name: 'Rescan encrypted folders',
      desc: 'Force a vault-wide encrypted folder scan. Use this after sync or migration events.',
      action: () => {
        void actions.runEncryptedFolderScan();
      },
    },
    {
      name: 'Anonymous usage telemetry',
      desc: 'Send anonymous usage events (encrypt, unlock, lock) to help improve the plugin. No vault paths, filenames, passwords, or file contents are ever collected. See the README privacy section for details.',
      control: {
        type: 'toggle',
        key: 'telemetryEnabled',
        defaultValue: true,
      },
    },
  ];
}
