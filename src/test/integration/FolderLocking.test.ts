import { TFile, TFolder } from 'obsidian';

import { createTestServices } from '../fixtures/VaultFixture';
test('should securely lock all folders', async () => {
  const { files, folderService } = createTestServices();
  const folder1 = new TFolder();
  folder1.path = 'f1';
  folder1.children = [];
  files.set(folder1.path, folder1);

  const folder2 = new TFolder();
  folder2.path = 'f2';
  folder2.children = [];
  files.set(folder2.path, folder2);

  await folderService.createEncryptedFolder(folder1, 'p1');
  await folderService.createEncryptedFolder(folder2, 'p2');

  expect(folderService.isUnlocked(folder1)).toBe(true);
  expect(folderService.isUnlocked(folder2)).toBe(true);

  await folderService.lockAllFolders();

  expect(folderService.isUnlocked(folder1)).toBe(false);
  expect(folderService.isUnlocked(folder2)).toBe(false);
});

it('should auto-lock unlocked folders when the app enters the background', async () => {
  const { files, folderService } = createTestServices();
  const folder = new TFolder();
  folder.path = 'background-lock';
  folder.children = [];
  files.set(folder.path, folder);

  folderService.setAutoLockSettings({ idleMinutes: 5, lockOnBackground: true });

  await folderService.createEncryptedFolder(folder, 'password123');

  const locked = await folderService.runBackgroundAutoLock();
  expect(locked).toBe(true);
  expect(folderService.isUnlocked(folder)).toBe(false);
});

it('should not auto-lock on background when the safeguard is disabled', async () => {
  const { files, folderService } = createTestServices();
  const folder = new TFolder();
  folder.path = 'background-disabled';
  folder.children = [];
  files.set(folder.path, folder);

  folderService.setAutoLockSettings({ idleMinutes: 5, lockOnBackground: false });

  await folderService.createEncryptedFolder(folder, 'password123');

  const locked = await folderService.runBackgroundAutoLock();
  expect(locked).toBe(false);
  expect(folderService.isUnlocked(folder)).toBe(true);
});

it('should auto-lock only folders whose per-folder inactivity timeout has elapsed', async () => {
  const { files, folderService } = createTestServices();
  const folderA = new TFolder();
  folderA.path = 'idle-lock-a';
  folderA.children = [];
  files.set(folderA.path, folderA);

  const folderB = new TFolder();
  folderB.path = 'idle-lock-b';
  folderB.children = [];
  files.set(folderB.path, folderB);

  folderService.setAutoLockSettings({ idleMinutes: 5, lockOnBackground: true });

  await folderService.createEncryptedFolder(folderA, 'password123');
  await folderService.createEncryptedFolder(folderB, 'password456');

  folderService.recordActivityForItem(folderA, 1_000);
  folderService.recordActivityForItem(folderB, 1_000);
  folderService.recordActivityForItem(folderB, 250_000);

  const locked = await folderService.runIdleAutoLock(301_000);
  expect(locked).toBe(true);
  expect(folderService.isUnlocked(folderA)).toBe(false);
  expect(folderService.isUnlocked(folderB)).toBe(true);
}, 20000);

it('should report idle lock countdowns for unlocked folders', async () => {
  const { files, folderService } = createTestServices();
  const folder = new TFolder();
  folder.path = 'idle-countdown';
  folder.children = [];
  files.set(folder.path, folder);

  folderService.setAutoLockSettings({ idleMinutes: 5, lockOnBackground: true });
  await folderService.createEncryptedFolder(folder, 'password123');
  folderService.recordActivityForItem(folder, 1_000);

  const countdown = folderService.getNextIdleLockCountdown(121_000);
  expect(countdown).toMatchObject({
    folderPath: 'idle-countdown',
    lastActivityAt: 1_000,
    locksAt: 301_000,
    remainingMs: 180_000,
    isExpired: false,
  });
});

it('should return the earliest idle lock countdown when multiple folders are unlocked', async () => {
  const { files, folderService } = createTestServices();
  const folderA = new TFolder();
  folderA.path = 'idle-earliest-a';
  folderA.children = [];
  files.set(folderA.path, folderA);

  const folderB = new TFolder();
  folderB.path = 'idle-earliest-b';
  folderB.children = [];
  files.set(folderB.path, folderB);

  folderService.setAutoLockSettings({ idleMinutes: 5, lockOnBackground: true });
  await folderService.createEncryptedFolder(folderA, 'password123');
  await folderService.createEncryptedFolder(folderB, 'password456');
  folderService.recordActivityForItem(folderA, 60_000);
  folderService.recordActivityForItem(folderB, 10_000);

  const countdown = folderService.getNextIdleLockCountdown(100_000);
  expect(countdown?.folderPath).toBe('idle-earliest-b');
  expect(countdown?.remainingMs).toBe(210_000);
});

it('should not report idle lock countdowns when inactivity locking is disabled', async () => {
  const { files, folderService } = createTestServices();
  const folder = new TFolder();
  folder.path = 'idle-countdown-disabled';
  folder.children = [];
  files.set(folder.path, folder);

  folderService.setAutoLockSettings({ idleMinutes: 0, lockOnBackground: true });
  await folderService.createEncryptedFolder(folder, 'password123');

  expect(folderService.getIdleLockCountdowns(1_000)).toEqual([]);
  expect(folderService.getNextIdleLockCountdown(1_000)).toBeNull();
});

it('should journal lock and unlock metadata state transitions', async () => {
  const { app, files, requireTFile, folderService } = createTestServices();
  const folder = new TFolder();
  folder.path = 'journal';
  folder.children = [];
  files.set(folder.path, folder);

  const file = new TFile();
  file.name = 'note.md';
  file.path = 'journal/note.md';
  file.stat = { size: 10, mtime: 0, ctime: 0 };
  Object.assign(file, { data: new TextEncoder().encode('my secret').buffer });
  file.parent = folder;
  folder.children.push(file);
  files.set(file.path, file);

  await folderService.createEncryptedFolder(folder, 'password123');
  await folderService.lockFolder(folder);

  const metaLocked = requireTFile('journal/obsidian-folder-meta.json');
  const lockedData = await app.vault.readBinary(metaLocked);
  const lockedState = JSON.parse(new TextDecoder().decode(lockedData));
  expect(lockedState.state).toBe('locked');

  await folderService.unlockFolder(folder, 'password123');

  const metaUnlocked = requireTFile('journal/obsidian-folder-meta.json');
  const unlockedData = await app.vault.readBinary(metaUnlocked);
  const unlockedState = JSON.parse(new TextDecoder().decode(unlockedData));
  expect(unlockedState.state).toBe('unlocked');
});

it('should lock and unlock an empty encrypted folder without getting stuck', async () => {
  const { app, files, requireTFile, folderService } = createTestServices();
  const folder = new TFolder();
  folder.path = 'empty-folder';
  folder.children = [];
  files.set(folder.path, folder);

  await folderService.createEncryptedFolder(folder, 'password123', true);

  const metaFile = requireTFile('empty-folder/obsidian-folder-meta.json');
  const lockedMetaData = await app.vault.readBinary(metaFile);
  const lockedMetadata = JSON.parse(new TextDecoder().decode(lockedMetaData));
  expect(lockedMetadata.state).toBe('locked');
  expect(lockedMetadata.expectedLockedFiles).toBe(0);

  const unlockSuccess = await folderService.unlockFolder(folder, 'password123');
  expect(unlockSuccess).toBe(true);
  expect(folderService.isUnlocked(folder)).toBe(true);

  const unlockedMetaData = await app.vault.readBinary(metaFile);
  const unlockedMetadata = JSON.parse(new TextDecoder().decode(unlockedMetaData));
  expect(unlockedMetadata.state).toBe('unlocked');
});

it('should report progress while encrypting folder contents', async () => {
  const { addFile, addFolder, encryptionService, folderService } = createTestServices();
  const folder = addFolder('progress-encrypt');
  addFile(folder, 'a.md', 'a');
  addFile(folder, 'b.md', 'b');
  const progress: string[] = [];
  const key = await encryptionService.generateMasterKey();

  const encryptedCount = await folderService.encryptFolderContents(folder, key, {
    onProgress: (event) => {
      progress.push(`${event.status}:${event.processedFiles}/${event.totalFiles}`);
    },
  });

  expect(encryptedCount).toBe(2);
  expect(progress[0]).toBe('preparing:0/2');
  expect(progress).toContain('complete:2/2');
});

it('should process small files with limited parallelism', async () => {
  const { addFile, addFolder, encryptionService, fileService, folderService } = createTestServices();
  const folder = addFolder('parallel-encrypt');
  addFile(folder, 'a.md', 'a');
  addFile(folder, 'b.md', 'b');
  addFile(folder, 'c.md', 'c');
  const key = await encryptionService.generateMasterKey();
  const originalReadBinary = fileService.readBinary.bind(fileService);
  let activeReads = 0;
  let maxActiveReads = 0;

  fileService.readBinary = async (file: TFile) => {
    activeReads += 1;
    maxActiveReads = Math.max(maxActiveReads, activeReads);
    await new Promise((resolve) => setTimeout(resolve, 10));
    const result = await originalReadBinary(file);
    activeReads -= 1;
    return result;
  };

  await folderService.encryptFolderContents(folder, key, {
    maxConcurrentFiles: 2,
    maxConcurrentBytes: 1024,
  });

  fileService.readBinary = originalReadBinary;
  expect(maxActiveReads).toBe(2);
});

it('should process files larger than the byte budget alone', async () => {
  const { addFile, addFolder, encryptionService, fileService, folderService } = createTestServices();
  const folder = addFolder('large-file-budget');
  const largeFile = addFile(folder, 'large.md', 'large');
  largeFile.stat.size = 100;
  const smallFile = addFile(folder, 'small.md', 'small');
  smallFile.stat.size = 1;
  const key = await encryptionService.generateMasterKey();
  const originalReadBinary = fileService.readBinary.bind(fileService);
  let activeReads = 0;
  let maxActiveReads = 0;

  fileService.readBinary = async (file: TFile) => {
    activeReads += 1;
    maxActiveReads = Math.max(maxActiveReads, activeReads);
    await new Promise((resolve) => setTimeout(resolve, 10));
    const result = await originalReadBinary(file);
    activeReads -= 1;
    return result;
  };

  await folderService.encryptFolderContents(folder, key, {
    maxConcurrentFiles: 3,
    maxConcurrentBytes: 50,
  });

  fileService.readBinary = originalReadBinary;
  expect(maxActiveReads).toBe(1);
});

it('should encrypt each file with one read, one staged write, and one rename', async () => {
  const { addFile, addFolder, encryptionService, fileService, folderService } = createTestServices();
  const folder = addFolder('op-count');
  addFile(folder, 'a.md', 'aaa');
  addFile(folder, 'b.md', 'bbb');
  const key = await encryptionService.generateMasterKey();

  const reads = vi.spyOn(fileService, 'readBinary');
  const writes = vi.spyOn(fileService, 'writeBinary');
  const renames = vi.spyOn(fileService, 'renameFile');

  await folderService.encryptFolderContents(folder, key);

  // Per file: 1 orig read + 1 tmp write + 1 rename (no read-back, no
  // duplicate final write). Shred performs the remaining modify.
  expect(reads).toHaveBeenCalledTimes(2);
  expect(writes).toHaveBeenCalledTimes(2);
  expect(renames).toHaveBeenCalledTimes(2);

  reads.mockRestore();
  writes.mockRestore();
  renames.mockRestore();
});
