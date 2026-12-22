import { App } from 'obsidian';
import type { Mock } from 'vitest';

import { PasswordModal } from '../ui/PasswordModal';

function enter(modal: PasswordModal, index: number, value: string) {
  const input = modal.contentEl.querySelectorAll('input')[index];
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
async function click(modal: PasswordModal) {
  modal.contentEl.querySelector('button')!.click();
  await Promise.resolve();
}
describe('PasswordModal Brute-Force Protection', () => {
  let app: App;
  let mockSubmit: Mock<(password: string, lockImmediately?: boolean) => Promise<boolean>>;

  beforeEach(() => {
    app = new App();
    mockSubmit = vi.fn<(password: string, lockImmediately?: boolean) => Promise<boolean>>();
  });

  it('should close the modal on a successful submission', async () => {
    mockSubmit.mockResolvedValue(true);
    const modal = new PasswordModal(app, 'Test Modal', mockSubmit);
    const closeSpy = vi.spyOn(modal, 'close');

    modal.onOpen();

    await click(modal);

    expect(closeSpy).toHaveBeenCalled();
    expect(mockSubmit).toHaveBeenCalled();
  });

  it('should track failed attempts and show remaining count', async () => {
    mockSubmit.mockResolvedValue(false);
    const modal = new PasswordModal(app, 'Test Modal', mockSubmit, false, 3);
    modal.onOpen();
    const errorEl = modal.contentEl.querySelector('.password-error')!;

    // Attempt 1
    await click(modal);
    expect(errorEl.textContent).toContain('2 attempts remaining');

    // Attempt 2
    await click(modal);
    expect(errorEl.textContent).toContain('1 attempts remaining');
  });

  it('should apply exponential backoff after max attempts', async () => {
    vi.useFakeTimers();
    mockSubmit.mockResolvedValue(false);
    const modal = new PasswordModal(app, 'Test Modal', mockSubmit, false, 2);
    modal.onOpen();
    const errorEl = modal.contentEl.querySelector('.password-error')!;

    // Attempt 1: does not hit maxAttempts (1 < 2)
    await click(modal);

    // Attempt 2: hits maxAttempts (2 >= 2), will trigger setTimeout
    const submitPromise = click(modal);

    // Flush microtasks to allow the async onSubmit to resolve
    await Promise.resolve();

    expect(errorEl.textContent).toContain('Too many attempts');

    await vi.runAllTimersAsync();
    await submitPromise;

    vi.useRealTimers();
  }, 10000);

  it('should handle errors from the submit callback gracefully', async () => {
    mockSubmit.mockRejectedValue(new Error('API Error'));
    const modal = new PasswordModal(app, 'Test Modal', mockSubmit);
    modal.onOpen();
    const errorEl = modal.contentEl.querySelector('.password-error')!;

    await click(modal);
    expect(errorEl.textContent).toContain('An error occurred: API Error');
  });

  it('should enforce minimum password length when lockToggle is enabled', async () => {
    mockSubmit.mockResolvedValue(true);
    const modal = new PasswordModal(app, 'Test Modal', mockSubmit, true);
    modal.onOpen();
    const errorEl = modal.contentEl.querySelector('.password-error')!;

    enter(modal, 0, 'short');
    await click(modal);

    expect(errorEl.textContent).toContain('Password must be at least 8 characters');
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it('should render badge and helper text explicitly', () => {
    const modal = new PasswordModal(app, 'Unlock folder', mockSubmit, false, 5, {
      badge: 'Master password',
      helperText: 'Uses your master password.',
    });
    modal.onOpen();
    expect(modal.contentEl.querySelector('.password-kind-badge')?.textContent).toBe('Master password');
    expect(modal.contentEl.querySelector('.password-kind-helper')?.textContent).toBe('Uses your master password.');
  });

  it('should require a title when labelField is required', async () => {
    mockSubmit.mockResolvedValue(true);
    const modal = new PasswordModal(app, 'Encrypt folder', mockSubmit, true, 5, { labelField: 'required' });
    modal.onOpen();
    const errorEl = modal.contentEl.querySelector('.password-error')!;

    enter(modal, 0, 'long-enough-password');
    enter(modal, 1, '   ');
    await click(modal);

    expect(errorEl.textContent).toContain('title is required');
    expect(mockSubmit).not.toHaveBeenCalled();

    enter(modal, 1, 'Banking docs');
    await click(modal);
    expect(mockSubmit).toHaveBeenCalledWith('long-enough-password', false, 'Banking docs', undefined);
  });

  it('should default to master kind and pass it to submit when toggle available', async () => {
    mockSubmit.mockResolvedValue(true);
    const modal = new PasswordModal(app, 'Encrypt folder', mockSubmit, true, 5, {
      kindToggle: { masterAvailable: true, defaultKind: 'master' },
      labelField: 'required',
    });
    modal.onOpen();

    enter(modal, 0, 'master-pass-123');
    await click(modal);
    expect(mockSubmit).toHaveBeenCalledWith('master-pass-123', false, undefined, 'master');
  });

  it('should fall back to custom when no master password exists', async () => {
    mockSubmit.mockResolvedValue(true);
    const modal = new PasswordModal(app, 'Encrypt folder', mockSubmit, true, 5, {
      kindToggle: { masterAvailable: false, defaultKind: 'custom' },
      labelField: 'required',
    });
    modal.onOpen();
    expect(modal.contentEl.textContent).toContain('No master password set');

    enter(modal, 0, 'custom-pass-123');
    enter(modal, 1, 'Personal');
    await click(modal);
    expect(mockSubmit).toHaveBeenCalledWith('custom-pass-123', false, 'Personal', 'custom');
  });
});

test('Enter and clicks share one submission during verification and backoff', async () => {
  vi.useFakeTimers();
  try {
    const submit = vi.fn<() => Promise<boolean>>(async () => false);
    const dispose = vi.fn<() => void>();
    const modal = new PasswordModal(new App(), 'Unlock', submit, false, 1, { onDispose: dispose });
    modal.open();
    enter(modal, 0, 'wrong');
    const key = (value: string) => modal.contentEl.dispatchEvent(new KeyboardEvent('keydown', { key: value }));
    key('Enter');
    key('Enter');
    await click(modal);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(modal.contentEl.querySelector('button')!.disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(1999);
    key('Enter');
    expect(submit).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await click(modal);
    expect(submit).toHaveBeenCalledTimes(2);
    key('Escape');
    modal.close();
    expect(dispose).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
