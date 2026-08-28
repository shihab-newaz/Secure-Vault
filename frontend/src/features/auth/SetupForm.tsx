import React, { useState } from "react";
import { useAuth } from "./AuthContext";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/Card";
import { Shield, KeyRound, Copy, CheckCircle2, Download, AlertTriangle } from "lucide-react";
import { useToast } from "@/components/ui/Toast";

export const SetupForm: React.FC = () => {
  const { setupVault } = useAuth();
  const { toast } = useToast();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [hasCopiedCodes, setHasCopiedCodes] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }
    if (password.length < 10) {
      setError("Master password must be at least 10 characters long");
      return;
    }

    setIsSubmitting(true);
    try {
      const codes = await setupVault(email, password);
      setRecoveryCodes(codes);
    } catch (err: any) {
      setError(err.message || "Failed to initialize vault");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyCodes = () => {
    if (!recoveryCodes) return;
    navigator.clipboard.writeText(recoveryCodes.join("\n"));
    setHasCopiedCodes(true);
    toast("Recovery codes copied to clipboard", "success");
  };

  const handleDownloadCodes = () => {
    if (!recoveryCodes) return;
    const blob = new Blob([
      "SECUREVAULT EMERGENCY RECOVERY CODES\n",
      "====================================\n",
      "Store these one-time codes in a secure, offline location.\n",
      "Each code can only be used once to reset your master password.\n\n",
      ...recoveryCodes.map((c, i) => `${i + 1}. ${c}\n`),
    ], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `securevault-recovery-codes-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    setHasCopiedCodes(true);
    toast("Recovery codes downloaded", "success");
  };

  if (recoveryCodes) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 relative z-10">
        <Card className="w-full max-w-lg border-emerald-500/30 bg-slate-900/90 shadow-2xl">
          <CardHeader className="text-center space-y-2 pb-4">
            <div className="mx-auto w-12 h-12 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center mb-1">
              <KeyRound className="w-6 h-6 text-emerald-400" />
            </div>
            <CardTitle className="text-xl font-bold text-white">Emergency Recovery Codes</CardTitle>
            <CardDescription className="text-slate-300 text-xs">
              Save these 8 one-time recovery codes now. They will <strong>never be shown again</strong>.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-lg flex items-start gap-2.5 text-xs text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
              <span>
                If you forget your master password, each recovery code can be used exactly once to reset your account.
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 font-mono text-sm bg-slate-950 p-4 rounded-lg border border-border">
              {recoveryCodes.map((code, idx) => (
                <div key={idx} className="flex items-center gap-2 text-slate-200">
                  <span className="text-muted-foreground text-xs">{idx + 1}.</span>
                  <span className="tracking-wider">{code}</span>
                </div>
              ))}
            </div>

            <div className="flex gap-2">
              <Button variant="cyber" className="flex-1 text-xs" onClick={handleCopyCodes}>
                <Copy className="w-3.5 h-3.5 mr-1.5" /> Copy All
              </Button>
              <Button variant="outline" className="flex-1 text-xs" onClick={handleDownloadCodes}>
                <Download className="w-3.5 h-3.5 mr-1.5" /> Download .txt
              </Button>
            </div>
          </CardContent>

          <CardFooter className="pt-2">
            <Button
              className="w-full"
              disabled={!hasCopiedCodes}
              onClick={() => window.location.reload()}
            >
              {hasCopiedCodes ? "I Have Saved My Codes — Enter Vault" : "Please Save Codes First"}
            </Button>
          </CardFooter>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 relative z-10">
      <Card className="w-full max-w-md border-border/80 bg-slate-900/80 shadow-2xl">
        <CardHeader className="text-center space-y-2 pb-5">
          <div className="mx-auto w-12 h-12 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center mb-1">
            <Shield className="w-6 h-6 text-emerald-400" />
          </div>
          <CardTitle className="text-2xl font-bold tracking-tight text-white">Initialize Vault</CardTitle>
          <CardDescription className="text-slate-300 text-xs">
            Create your primary vault credentials to activate application-layer envelope encryption.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="p-3 text-xs rounded-lg border border-red-500/30 bg-red-500/10 text-red-300">
                {error}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Owner Email</label>
              <Input
                type="email"
                required
                placeholder="you@domain.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Master Password (min 10 chars)</label>
              <Input
                type="password"
                required
                placeholder="••••••••••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Confirm Master Password</label>
              <Input
                type="password"
                required
                placeholder="••••••••••••••••"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <Button type="submit" className="w-full mt-2 font-medium" disabled={isSubmitting}>
              {isSubmitting ? "Setting up cryptographic keys..." : "Complete Vault Setup"}
            </Button>
          </form>
        </CardContent>

        <CardFooter className="border-t border-border/40 text-center text-xs text-muted-foreground pt-4">
          <p className="text-slate-400">
            Designed with controls aligned to OWASP ASVS 5.0.0 & GDPR privacy principles.
          </p>
        </CardFooter>
      </Card>
    </div>
  );
};
