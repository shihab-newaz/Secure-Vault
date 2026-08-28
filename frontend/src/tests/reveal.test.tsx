import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { RevealModal } from '../features/credentials/RevealModal';
import { ToastProvider } from '../components/ui/Toast';
import { api } from '../lib/api';

vi.mock('../lib/api', () => ({
  api: {
    credentials: {
      reveal: vi.fn(),
    },
  },
}));

describe('Reveal Modal & 15-Second Auto-Remasking', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('prompts for password and reveals secret on successful authentication', async () => {
    const mockSecret = 'disclosed_secret_token_123';
    vi.mocked(api.credentials.reveal).mockResolvedValueOnce({ value: mockSecret });
    const onClose = vi.fn();

    render(
      <ToastProvider>
        <RevealModal
          credentialId="cred-1"
          credentialName="AWS Root"
          field="password"
          onClose={onClose}
        />
      </ToastProvider>
    );

    // Initial state: Password confirmation modal
    expect(screen.getByText('Confirm Master Password')).toBeInTheDocument();
    const input = screen.getByPlaceholderText('••••••••••••••••');

    // Type password
    fireEvent.change(input, { target: { value: 'MasterPass123!' } });

    // Submit
    const submitBtn = screen.getByText('Reveal Secret');
    fireEvent.click(submitBtn);

    // After async resolution: Secret appears
    await act(async () => {
      await Promise.resolve();
    });

    expect(api.credentials.reveal).toHaveBeenCalledWith('cred-1', 'password', 'MasterPass123!');
    expect(screen.getByText(mockSecret)).toBeInTheDocument();
    expect(screen.getByText(/Auto-remasking in 15s/)).toBeInTheDocument();

    // Advance timer by 15 seconds
    for (let second = 0; second < 15; second += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
    }

    // Invariant: Modal triggers onClose and resets
    expect(onClose).toHaveBeenCalled();
  });

  it('displays error and keeps secret hidden if password verification fails', async () => {
    vi.mocked(api.credentials.reveal).mockRejectedValueOnce(new Error('Password confirmation failed'));
    const onClose = vi.fn();

    render(
      <ToastProvider>
        <RevealModal
          credentialId="cred-1"
          credentialName="AWS Root"
          field="password"
          onClose={onClose}
        />
      </ToastProvider>
    );

    const input = screen.getByPlaceholderText('••••••••••••••••');
    fireEvent.change(input, { target: { value: 'WrongPass!' } });
    fireEvent.click(screen.getByText('Reveal Secret'));

    await act(async () => {
      await Promise.resolve();
    });

    // Error message displayed
    expect(screen.getByText('Password confirmation failed')).toBeInTheDocument();
    expect(screen.queryByText('Disclosed Secret')).not.toBeInTheDocument();
  });
});
