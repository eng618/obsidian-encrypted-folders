import type { Setting, SettingDefinitionItem } from 'obsidian';

import type EncryptedFoldersPlugin from '../../../main';
import { describePasswordKind } from '../../models/PasswordManagement';
import type { FolderPasswordSummary } from '../../services/FolderService';
export function passwordSettings(
  plugin: EncryptedFoldersPlugin,
  getSummaries: () => FolderPasswordSummary[],
  actions: {
    openMasterSetup: () => void;
    openMasterChange: () => void;
    openMasterRemove: () => void;
    refreshFolderSummaries: () => void;
  },
): SettingDefinitionItem[] {
  return [
    {
      name: 'Master password',
      desc: 'Optional default password for folders. Folders encrypted with it show a Master password badge; others use titled custom passwords.',
    },
    {
      name: 'Master password status',
      render: (setting: Setting) => {
        const record = plugin.settings.masterPassword;
        if (record) {
          const updated = new Date(record.updatedAt).toLocaleDateString();
          setting.setDesc(`Set — last changed ${updated}. One recovery key covers every master folder.`);
        } else {
          setting.setDesc('Not set. Each folder currently needs its own custom password.');
        }
      },
    },
    {
      name: 'Set up master password',
      desc: 'Choose a master password. You will receive one recovery key covering every master folder.',
      visible: () => !plugin.settings.masterPassword,
      action: () => {
        actions.openMasterSetup();
      },
    },
    {
      name: 'Change master password',
      desc: 'Re-wraps every master folder at once. Folders may stay locked; file contents are untouched.',
      visible: () => !!plugin.settings.masterPassword,
      action: () => {
        actions.openMasterChange();
      },
    },
    {
      name: 'Remove master password',
      desc: 'Only available once no folder uses it. Convert master folders to custom passwords first.',
      visible: () => !!plugin.settings.masterPassword,
      action: () => {
        actions.openMasterRemove();
      },
    },
    {
      name: 'Folders and passwords',
      desc: 'Which password protects each folder. Right-click (or long-press) a folder for switch, change, and rename actions.',
      render: (setting: Setting) => {
        const summaries = getSummaries();
        if (summaries.length === 0) {
          setting.setDesc('Refresh the folder list to check password assignments.');
          return;
        }
        const lines = summaries.map((s) =>
          s.kind === 'master'
            ? `🔑 ${s.path} — Master password`
            : `🔑 ${s.path} — ${describePasswordKind(s.kind, s.label)}`,
        );
        setting.setDesc(lines.join('\n'));
      },
    },
    {
      name: 'Refresh folder list',
      desc: 'Re-read folder metadata for the list above.',
      action: () => {
        void actions.refreshFolderSummaries();
      },
    },
  ];
}
