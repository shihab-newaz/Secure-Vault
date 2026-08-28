export type CredentialType = 'website' | 'application' | 'api' | 'database' | 'generic';

export interface User {
  id: string;
  email: string;
  created_at: string;
}

export interface CredentialMetadata {
  id: string;
  user_id: string;
  type: CredentialType;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface CredentialDetail extends CredentialMetadata {
  payload: Record<string, any>;
}

export interface AuditEvent {
  id: string;
  user_id?: string;
  credential_id?: string;
  event_type: string;
  ip_address: string;
  user_agent: string;
  metadata: Record<string, any>;
  created_at: string;
}

export interface APIError {
  error: {
    code: string;
    message: string;
  };
}
