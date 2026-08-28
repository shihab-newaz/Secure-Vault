import React from "react";
import { useAuth } from "@/features/auth/AuthContext";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Shield, KeyRound, Clock, Settings, LogOut, Lock } from "lucide-react";

interface NavbarProps {
  activeTab: "vault" | "audit" | "settings";
  onTabChange: (tab: "vault" | "audit" | "settings") => void;
}

export const Navbar: React.FC<NavbarProps> = ({ activeTab, onTabChange }) => {
  const { user, logout } = useAuth();

  return (
    <header className="border-b border-border/80 bg-slate-950/80 backdrop-blur-md sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
        {/* Brand */}
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center shadow-sm shadow-emerald-950/50">
              <Shield className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <span className="font-bold text-base tracking-tight text-white flex items-center gap-1.5">
                SecureVault
              </span>
              <span className="text-[10px] text-muted-foreground block -mt-1 font-mono">
                AES-256-GCM &bull; Argon2id
              </span>
            </div>
          </div>

          {/* Nav Tabs */}
          <nav className="hidden md:flex items-center gap-1">
            <button
              onClick={() => onTabChange("vault")}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                activeTab === "vault"
                  ? "bg-slate-900 text-emerald-400 border border-border"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" /> Vault
            </button>

            <button
              onClick={() => onTabChange("audit")}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                activeTab === "audit"
                  ? "bg-slate-900 text-emerald-400 border border-border"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Clock className="w-3.5 h-3.5" /> Audit Trail
            </button>

            <button
              onClick={() => onTabChange("settings")}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                activeTab === "settings"
                  ? "bg-slate-900 text-emerald-400 border border-border"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Settings className="w-3.5 h-3.5" /> Settings & Privacy
            </button>
          </nav>
        </div>

        {/* Right side status and logout */}
        <div className="flex items-center gap-3">
          <div className="hidden sm:flex items-center gap-2">
            <Badge variant="emerald" className="text-[10px] font-mono">
              <Lock className="w-3 h-3 mr-1" /> ENCRYPTED
            </Badge>
            <span className="text-xs text-muted-foreground font-mono hidden lg:inline">
              {user?.email}
            </span>
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={logout}
            className="text-xs text-muted-foreground hover:text-red-400 hover:bg-red-950/20"
          >
            <LogOut className="w-3.5 h-3.5 mr-1" /> Logout
          </Button>
        </div>
      </div>

      {/* Mobile nav */}
      <div className="flex md:hidden border-t border-border/40 px-4 py-2 gap-1 bg-slate-950/90">
        <button
          onClick={() => onTabChange("vault")}
          className={`flex-1 py-1.5 rounded text-xs text-center font-medium ${
            activeTab === "vault" ? "bg-slate-900 text-emerald-400" : "text-muted-foreground"
          }`}
        >
          Vault
        </button>
        <button
          onClick={() => onTabChange("audit")}
          className={`flex-1 py-1.5 rounded text-xs text-center font-medium ${
            activeTab === "audit" ? "bg-slate-900 text-emerald-400" : "text-muted-foreground"
          }`}
        >
          Audit
        </button>
        <button
          onClick={() => onTabChange("settings")}
          className={`flex-1 py-1.5 rounded text-xs text-center font-medium ${
            activeTab === "settings" ? "bg-slate-900 text-emerald-400" : "text-muted-foreground"
          }`}
        >
          Settings
        </button>
      </div>
    </header>
  );
};
