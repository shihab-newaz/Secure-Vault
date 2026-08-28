import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CredentialCard } from '../features/credentials/CredentialCard';
import { ToastProvider } from '../components/ui/Toast';
import { api } from '../lib/api';
import { CredentialMetadata } from '../lib/types';

vi.mock('../lib/api', () => ({
  api: {
    credentials: {
      copy: vi.fn(),
      reveal: vi.fn(),
    },
  },
}));

const mockWebsiteCred: CredentialMetadata = {
  id: 'c1-uuid-1234',
  user_id: 'u1-uuid-5678',
  type: 'website',
  name: 'GitHub Production',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

describe('Credential Masking Invariants', () => {
  it('renders masked bullets and never renders plaintext secrets on initial display', () => {
    render(
      <ToastProvider>
        <CredentialCard
          credential={mockWebsiteCred}
          onEdit={() => {}}
          onDelete={() => {}}
        />
      </ToastProvider>
    );

    // Friendly name is rendered
    expect(screen.getByText('GitHub Production')).toBeInTheDocument();

    // Masked bullets are rendered
    const maskedBullets = screen.getAllByText('••••••••••');
    expect(maskedBullets.length).toBeGreaterThanOrEqual(2); // Username and Password

    // Plaintext secrets must NEVER be present in the document
    expect(screen.queryByText('super_secret_github_pass')).not.toBeInTheDocument();
    expect(screen.queryByText('sk_live_12345')).not.toBeInTheDocument();
  });

  it('pipes secret directly to navigator.clipboard.writeText without rendering in DOM', async () => {
    const mockSecret = 'secret_copied_value_999';
    vi.mocked(api.credentials.copy).mockResolvedValueOnce({ value: mockSecret });

    render(
      <ToastProvider>
        <CredentialCard
          credential={mockWebsiteCred}
          onEdit={() => {}}
          onDelete={() => {}}
        />
      </ToastProvider>
    );

    // Find and click the password copy button
    const copyButtons = screen.getAllByTitle(/Copy/);
    fireEvent.click(copyButtons[0]);

    fireEvent.change(screen.getByLabelText('Account password'), {
      target: { value: 'MasterPassword123!' },
    });
    const confirmButton = screen
      .getAllByRole('button', { name: /^Copy$/ })
      .find((button) => button.getAttribute('type') === 'submit');
    expect(confirmButton).toBeDefined();
    fireEvent.click(confirmButton!);

    await waitFor(() => {
      expect(api.credentials.copy).toHaveBeenCalledWith(
        'c1-uuid-1234',
        expect.any(String),
        'MasterPassword123!'
      );
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(mockSecret);
    });

    // Invariant: The secret value should NOT be rendered as visible text anywhere in the component
    expect(screen.queryByText(mockSecret)).not.toBeInTheDocument();
  });
});
