import { PasswordPromptSession } from '../ui/flows/PasswordPromptSession';
import { createTestServices } from './fixtures/VaultFixture';

vi.mock('../ui/ProcessingRunner', () => ({
  runWithProcessingModal: (_app: unknown, _title: string, run: () => unknown) => run(),
}));

test('operational errors leave the retry budget intact and Escape clears the derivation cache', async () => {
  const { folderService, app, addFolder } = createTestServices();
  const folder = addFolder('sync');
  const cache = folderService.createDerivationCache();
  const clear = vi.spyOn(cache, 'clear');
  vi.spyOn(folderService, 'createDerivationCache').mockReturnValue(cache);
  const modal = new PasswordPromptSession(folderService, app, folder, 'auto').create('Unlock', 2, {});
  modal.open();
  const button = modal.contentEl.querySelector('button')!;
  const error = modal.contentEl.querySelector('.password-error')!;
  button.click();
  await vi.waitFor(() => expect(error.textContent).toContain('metadata is unavailable'));
  await folderService.createEncryptedFolder(folder, 'fixture-pass', true);
  button.click();
  await vi.waitFor(() => expect(error.textContent).toContain('1 attempts remaining'), { timeout: 10000 });
  clear.mockClear();
  modal.contentEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect(clear).toHaveBeenCalledOnce();
});

test('recovery prompt identifies the expected input', () => {
  const { folderService, app, addFolder } = createTestServices();
  const modal = new PasswordPromptSession(folderService, app, addFolder('folder'), 'recovery').create('Unlock', 3, {});
  modal.open();
  expect(modal.contentEl.querySelector('input')?.placeholder).toBe('Enter recovery key');
  modal.close();
});
