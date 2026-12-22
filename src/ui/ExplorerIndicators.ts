import type { App } from 'obsidian';
import { TFolder } from 'obsidian';

import { plaintextLabel } from '../models/FolderStatus';
import type { FolderService } from '../services/FolderService';

export function getIndicatorClass(isEncrypted: boolean, isUnlocked: boolean, count = 0): string | null {
  if (!isEncrypted) {
    return null;
  }
  if (isUnlocked) return 'ef-folder-unlocked';
  return count ? 'ef-folder-warning' : 'ef-folder-locked';
}

export function updateExplorerIndicators(app: App, folderService: FolderService): void {
  for (const leaf of app.workspace.getLeavesOfType('file-explorer')) {
    const titles = leaf.view.containerEl.querySelectorAll<HTMLElement>('.nav-folder-title');
    for (const el of titles) {
      const path =
        el.dataset.path ?? el.querySelector('.nav-folder-title-content, .nav-folder-title-title')?.textContent;
      const folder = path ? app.vault.getAbstractFileByPath(path) : null;
      let indicator: string | null = null;
      let count = 0;
      let warning = '';
      if (folder instanceof TFolder) {
        const status = folderService.getFolderStatus(folder);
        count = status.count;
        if (status.kind === 'error') {
          indicator = 'ef-folder-warning';
          warning = 'Protection unknown. Check folder metadata and rescan.';
        } else if (status.kind !== 'processing' && status.kind !== 'unencrypted')
          indicator = getIndicatorClass(true, status.kind === 'unlocked', count);
      }
      for (const name of ['ef-folder-locked', 'ef-folder-unlocked', 'ef-folder-warning']) {
        if (el.classList.contains(name) !== (indicator === name)) el.classList.toggle(name, indicator === name);
      }
      if (count || warning) {
        el.dataset.efWarning = warning || plaintextLabel(count);
        el.setAttribute('aria-description', el.dataset.efWarning);
      } else if (el.dataset.efWarning) {
        if (el.getAttribute('aria-description') === el.dataset.efWarning) el.removeAttribute('aria-description');
        delete el.dataset.efWarning;
      }
    }
  }
}

// Obsidian can mount nested folder rows after the initial vault scan.
export function observeExplorer(app: App, folderService: FolderService): () => void {
  const refresh = () => scheduleExplorerIndicators(app, folderService);
  const observer = new MutationObserver((changes) => {
    if (
      changes.some(
        (change) =>
          change.type === 'attributes' ||
          Array.from(change.addedNodes).some(
            (node) =>
              node instanceof Element && (node.matches('.nav-folder-title') || node.querySelector('.nav-folder-title')),
          ),
      )
    )
      refresh();
  });
  const attach = () => {
    observer.disconnect();
    for (const leaf of app.workspace.getLeavesOfType('file-explorer')) {
      observer.observe(leaf.view.containerEl, { childList: true, subtree: true, attributeFilter: ['data-path'] });
    }
    refresh();
  };
  const event = app.workspace.on('layout-change', attach);
  attach();
  return () => {
    observer.disconnect();
    scheduled.get(folderService)?.();
    scheduled.delete(folderService);
    app.workspace.offref(event);
  };
}

const scheduled = new WeakMap<FolderService, () => void>();

/**
 * Coalesces rapid indicator refreshes (e.g. one per file during batch
 * encrypt/decrypt) into a single DOM pass on the next animation frame.
 */
export function scheduleExplorerIndicators(app: App, folderService: FolderService): void {
  if (scheduled.has(folderService)) {
    return;
  }

  const run = () => {
    scheduled.delete(folderService);
    updateExplorerIndicators(app, folderService);
  };
  if (typeof window.requestAnimationFrame === 'function') {
    const id = window.requestAnimationFrame(run);
    scheduled.set(folderService, () => window.cancelAnimationFrame(id));
  } else {
    const id = window.setTimeout(run, 0);
    scheduled.set(folderService, () => window.clearTimeout(id));
  }
}
