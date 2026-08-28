import React, { useState } from "react";
import { useAuth } from "./AuthContext";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/Card";
import { Shield, KeyRound, AlertCircle, ArrowRight, Lock } from "lucide-react";
import { RecoveryModal } from "./RecoveryModal";

export const LoginForm: React.FC = () => {
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showRecovery, setShowRecovery] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await login(email, password);
    } catch (err: any) {
      setError(err.message || "Invalid authentication credentials");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 relative z-10">
      <Card className="w-full max-w-md border-border/80 bg-slate-900/80 shadow-2xl shadow-emerald-950/20">
        <CardHeader className="space-y-2 text-center pb-6">
          <div className="mx-auto w-12 h-12 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center mb-1">
            <Shield className="w-6 h-6 text-emerald-400" />
          </div>
          <CardTitle className="text-2xl font-bold tracking-tight text-white">
            SecureVault
          </CardTitle>
          <CardDescription className="text-muted-foreground text-sm">
            High-Assurance Personal Credential Vault
          </CardDescription>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="flex items-center gap-2.5 p-3 text-xs rounded-lg border border-red-500/30 bg-red-500/10 text-red-300">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">
                Vault Account Email
              </label>
              <Input
                type="email"
                required
                placeholder="user@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                disabled={isSubmitting}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-slate-300">
                  Master Password
                </label>
                <button
                  type="button"
                  onClick={() => setShowRecovery(true)}
                  className="text-xs text-emerald-400 hover:text-emerald-300 transition-colors"
                >
                  Lost Access?
                </button>
              </div>
              <Input
                type="password"
                required
                placeholder="••••••••••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                disabled={isSubmitting}
              />
            </div>

            <Button
              type="submit"
              className="w-full mt-2 font-medium"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <span className="flex items-center gap-2">
                  <Lock className="w-4 h-4 animate-spin" /> Verifying Argon2id Hash...
                </span>
              ) : (
                <span className="flex items-center justify-center gap-2">
                  Unlock Vault <ArrowRight className="w-4 h-4" />
                </span>
              )}
            </Button>
          </form>
        </CardContent>

        <CardFooter className="flex flex-col gap-2 pt-2 border-t border-border/40 text-center text-xs text-muted-foreground">
          <p className="flex items-center justify-center gap-1.5 text-slate-400">
            <Lock className="w-3.5 h-3.5 text-emerald-400/80" />
            Protected by Argon2id & AES-256-GCM Envelope Encryption
          </p>
        </CardFooter>
      </Card>

      {showRecovery && (
        <RecoveryModal onClose={() => setShowRecovery(false)} />
      )}
    </div>
  );
};
