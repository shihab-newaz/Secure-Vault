import React, { useState } from "react";
import { AuthProvider, useAuth } from "./features/auth/AuthContext";
import { ToastProvider } from "./components/ui/Toast";
import { SetupForm } from "./features/auth/SetupForm";
import { LoginForm } from "./features/auth/LoginForm";
import { Layout } from "./components/Layout";
import { CredentialList } from "./features/credentials/CredentialList";
import { AuditLogTable } from "./features/audit/AuditLogTable";
import { SettingsView } from "./features/settings/SettingsView";
import { Shield, Loader2 } from "lucide-react";

const AppContent: React.FC = () => {
  const { isLoading, isAuthenticated, isVaultInitialized } = useAuth();
  const [activeTab, setActiveTab] = useState<"vault" | "audit" | "settings">("vault");

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center animate-pulse">
          <Shield className="w-6 h-6 text-emerald-400" />
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground font-mono">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
          <span>INITIALIZING SECURE SESSION...</span>
        </div>
      </div>
    );
  }

  // If vault has not been provisioned yet, show setup flow
  if (isVaultInitialized === false) {
    return <SetupForm />;
  }

  // If user is not authenticated, show login
  if (!isAuthenticated) {
    return <LoginForm />;
  }

  // Authenticated Vault Dashboard
  return (
    <Layout activeTab={activeTab} onTabChange={setActiveTab}>
      {activeTab === "vault" && <CredentialList />}
      {activeTab === "audit" && <AuditLogTable />}
      {activeTab === "settings" && <SettingsView />}
    </Layout>
  );
};

export const App: React.FC = () => {
  return (
    <ToastProvider>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </ToastProvider>
  );
};

export default App;
