import type { TFolder } from 'obsidian';
import { normalizePath } from 'obsidian';

export class FolderReadme {
  private readonly README_FILE_NAME = 'README_ENCRYPTED.md';
  getReadmePath(folderPath: string): string {
    return normalizePath(`${folderPath}/${this.README_FILE_NAME}`);
  }

  private getFolderDisplayName(folder: TFolder): string {
    if (folder.name && folder.name.trim().length > 0) {
      return folder.name;
    }

    const segments = normalizePath(folder.path)
      .split('/')
      .filter((segment) => segment.length > 0);
    return segments.length > 0 ? segments[segments.length - 1] : folder.path;
  }

  buildReadmeContent(folder: TFolder): string {
    const folderName = this.getFolderDisplayName(folder);
    return `
# Encrypted files in ${folderName}

**Obsidian Encrypted Folders** protects the contents of the \`.locked\` files in this folder.

Files added while the folder is locked can still be readable without a password. If you see a warning, right-click or long-press this folder and choose the **Encrypt** action showing the number of unencrypted files.

### 🔑 How to unlock

1. Desktop: Right-click this folder in the file explorer, then select **Unlock folder**.
2. Mobile: Long-press this folder in the file explorer, then select **Unlock folder**.
3. Enter your password to restore your files.

*Note: The ".locked" files are your encrypted data. Do not delete or modify them while the folder is locked.*
`.trim();
  }
}
