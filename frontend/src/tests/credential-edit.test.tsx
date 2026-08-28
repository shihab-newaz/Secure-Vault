import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui/Toast';
import { CredentialDialog } from '../features/credentials/CredentialDialog';
import { api } from '../lib/api';
import type { CredentialMetadata } from '../lib/types';

vi.mock('../lib/api', () => ({
  api: {
    credentials: {
      get: vi.fn(),
      update: vi.fn(),
      create: vi.fn(),
    },
  },
}));

describe('Credential editing', () => {
  it('never submits a masked placeholder when a secret is left unchanged', async () => {
    const credential: CredentialMetadata = {
      id: 'credential-1',
      user_id: 'user-1',
      type: 'website',
      name: 'GitHub',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    vi.mocked(api.credentials.get).mockResolvedValueOnce({
      ...credential,
      payload: {
        url: 'https://github.com',
        username: 'octocat',
        password: '••••••••••••',
      },
    });
    vi.mocked(api.credentials.update).mockResolvedValueOnce(credential);

    render(
      <ToastProvider>
        <CredentialDialog
          isOpen
          initialData={credential}
          onClose={() => undefined}
          onSuccess={() => undefined}
        />
      </ToastProvider>
    );

    await waitFor(() => expect(api.credentials.get).toHaveBeenCalledWith('credential-1'));
    const passwordInput = screen.getByLabelText('Password');
    expect(passwordInput).toHaveValue('');

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => expect(api.credentials.update).toHaveBeenCalled());
    const submittedPayload = vi.mocked(api.credentials.update).mock.calls[0][3];
    expect(submittedPayload).not.toHaveProperty('password');
    expect(JSON.stringify(submittedPayload)).not.toContain('••••');
  });
});
