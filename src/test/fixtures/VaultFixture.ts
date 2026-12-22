import { App, TFile, TFolder } from 'obsidian';

import type { MasterPasswordRecord } from '../../models/PasswordManagement';
import { EncryptionService } from '../../services/EncryptionService';
import { FileService } from '../../services/FileService';
import { FolderService } from '../../services/FolderService';
import type { FolderServiceDeps } from '../../services/FolderService';

export function VaultFixture(app = new App()) {
  const files = (app.vault as unknown as { files: Map<string, TFile | TFolder> }).files;
  function emit(event: 'create' | 'delete' | 'modify' | 'rename', item: TFile | TFolder, oldPath?: string) {
    for (const [name, handler] of vi.mocked(app.vault.on).mock.calls) {
      if (name === event && typeof handler === 'function') Reflect.apply(handler, app.vault, [item, oldPath]);
    }
  }

  const requireTFile = (path: string): TFile => {
    const file = app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) {
      throw new Error(`Expected TFile at path: ${path}`);
    }
    return file;
  };

  const getOptionalTFile = (path: string): TFile | null => {
    const file = app.vault.getAbstractFileByPath(path);
    return file instanceof TFile ? file : null;
  };

  const addFolder = (path: string, parent?: TFolder): TFolder => {
    const folder = new TFolder();
    folder.path = path;
    folder.name = path.split('/').pop() ?? path;
    folder.children = [];
    if (parent) {
      folder.parent = parent;
      parent.children.push(folder);
    }
    files.set(folder.path, folder);
    return folder;
  };

  const addFile = (folder: TFolder, name: string, content: string): TFile => {
    const file = new TFile();
    file.name = name;
    file.path = `${folder.path}/${name}`;
    file.stat = { size: content.length, mtime: 0, ctime: 0 };
    Object.assign(file, { data: new TextEncoder().encode(content).buffer });
    file.parent = folder;
    folder.children.push(file);
    files.set(file.path, file);
    return file;
  };

  return { app, files, emit, requireTFile, getOptionalTFile, addFolder, addFile };
}

export function createTestServices(
  deps: FolderServiceDeps = {},
  fixture = VaultFixture(),
  encryptionService = new EncryptionService(),
) {
  const { app } = fixture;
  const fileService = new FileService(app.vault, async (file) => {
    await app.fileManager.trashFile(file);
  });
  let record: MasterPasswordRecord | null = null;
  const failures = { masterSave: false };
  const folderService = new FolderService(encryptionService, fileService, app, {
    masterPasswordStore: {
      load: () => record,
      save: async (value) => {
        if (failures.masterSave) throw new Error('settings write failed');
        record = value;
      },
    },
    ...deps,
  });
  return { ...fixture, failures, encryptionService, fileService, folderService };
}
