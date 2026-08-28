import React from "react";
import { Navbar } from "./Navbar";

interface LayoutProps {
  activeTab: "vault" | "audit" | "settings";
  onTabChange: (tab: "vault" | "audit" | "settings") => void;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({ activeTab, onTabChange, children }) => {
  return (
    <div className="min-h-screen flex flex-col bg-background relative overflow-hidden">
      <div className="cyber-glow" />

      <Navbar activeTab={activeTab} onTabChange={onTabChange} />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 relative z-10">
        {children}
      </main>

      <footer className="border-t border-border/50 py-6 text-center text-xs text-muted-foreground bg-slate-950/60 backdrop-blur-sm relative z-10">
        <div className="max-w-4xl mx-auto px-4 space-y-2">
          <p className="text-slate-400">
            <strong>Security Assumption:</strong> SecureVault uses server-side envelope encryption with AES-256-GCM and is <strong>not</strong> a zero-knowledge vault.
          </p>
          <p className="text-[11px] text-slate-400">
            Designed with controls aligned to OWASP ASVS 5.0.0, GDPR privacy principles, and SOC 2 Trust Services Criteria.
          </p>
        </div>
      </footer>
    </div>
  );
};
