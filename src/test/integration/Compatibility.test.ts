import { readFileSync } from 'node:fs';

import { createTestServices } from '../fixtures/VaultFixture';

test('restores a locked folder written by cde3542', async () => {
  const { folderService, addFolder, requireTFile, app } = createTestServices();
  const folder = addFolder('legacy');
  const fixture = JSON.parse(readFileSync('src/test/fixtures/legacy.json', 'utf8')) as {
    metadata: string;
    payload: string;
  };
  for (const [name, data] of Object.entries({
    'obsidian-folder-meta.json': fixture.metadata,
    'note.md.locked': fixture.payload,
  })) {
    await app.vault.createBinary('legacy/' + name, Uint8Array.from(Buffer.from(data, 'base64')).buffer);
  }
  expect(await folderService.unlockFolder(folder, 'fixture-only')).toBe(true);
  expect(
    await app.vault.readBinary(requireTFile('legacy/note.md')).then((data) => new TextDecoder().decode(data)),
  ).toBe('previous version');
});
