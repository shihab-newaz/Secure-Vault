import { CredentialMetadata, CredentialDetail, CredentialType, AuditEvent, User } from './types';

const API_BASE = '/api';

export class AppAPIError extends Error {
  code: string;
  status: number;

  constructor(message: string, code: string = 'API_ERROR', status: number = 500) {
    super(message);
    this.name = 'AppAPIError';
    this.code = code;
    this.status = status;
  }
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const url = `${API_BASE}${endpoint}`;
  const headers = new Headers(options.headers || {});

  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  // Set anti-CSRF custom header
  headers.set('X-CSRF-Token', 'securevault_csrf_guard');
  headers.set('X-Requested-With', 'XMLHttpRequest');

  const config: RequestInit = {
    ...options,
    headers,
    credentials: 'include', // Ensure HttpOnly cookies are attached
  };

  try {
    const res = await fetch(url, config);

    if (res.status === 204) {
      return {} as T;
    }

    const data = await res.json().catch(() => null);

    if (!res.ok) {
      const code = data?.error?.code || 'UNKNOWN_ERROR';
      const message = data?.error?.message || `Request failed with status ${res.status}`;
      throw new AppAPIError(message, code, res.status);
    }

    return data as T;
  } catch (err) {
    if (err instanceof AppAPIError) {
      throw err;
    }
    throw new AppAPIError((err as Error).message || 'Network error occurred');
  }
}

export const api = {
  auth: {
    getStatus: () => request<{ initialized: boolean }>('/auth/status'),
    setup: (email: string, password: string) =>
      request<{ user: User; recovery_codes: string[] }>('/auth/setup', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      }),
    login: (email: string, password: string) =>
      request<{ user: User; message: string }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      }),
    logout: () =>
      request<{ message: string }>('/auth/logout', {
        method: 'POST',
      }),
    getSession: () =>
      request<{ authenticated: boolean; user: User }>('/auth/session'),
    recover: (email: string, recovery_code: string, new_password: string) =>
      request<{ message: string }>('/auth/recover', {
        method: 'POST',
        body: JSON.stringify({ email, recovery_code, new_password }),
      }),
    changePassword: (old_password: string, new_password: string) =>
      request<{ message: string }>('/auth/password', {
        method: 'PUT',
        body: JSON.stringify({ old_password, new_password }),
      }),
  },

  credentials: {
    list: () =>
      request<{ credentials: CredentialMetadata[] }>('/credentials'),
    create: (type: CredentialType, name: string, payload: Record<string, any>) =>
      request<CredentialMetadata>('/credentials', {
        method: 'POST',
        body: JSON.stringify({ type, name, payload }),
      }),
    get: (id: string) =>
      request<CredentialDetail>(`/credentials/${id}`),
    update: (id: string, type: CredentialType, name: string, payload: Record<string, any>) =>
      request<CredentialMetadata>(`/credentials/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ type, name, payload }),
      }),
    delete: (id: string) =>
      request<{ message: string }>(`/credentials/${id}`, {
        method: 'DELETE',
      }),
    copy: (id: string, field: string, password: string) =>
      request<{ value: string }>(`/credentials/${id}/copy`, {
        method: 'POST',
        body: JSON.stringify({ field, password }),
      }),
    reveal: (id: string, field: string, password: string) =>
      request<{ value: string }>(`/credentials/${id}/reveal`, {
        method: 'POST',
        body: JSON.stringify({ field, password }),
      }),
  },

  audit: {
    list: (limit = 50, offset = 0) =>
      request<{ audit_events: AuditEvent[]; limit: number; offset: number }>(
        `/audit-events?limit=${limit}&offset=${offset}`
      ),
  },

  account: {
    export: () => `${API_BASE}/account/export`,
    delete: (password: string) =>
      request<{ message: string }>('/account', {
        method: 'DELETE',
        body: JSON.stringify({ password }),
      }),
  },
};
