import React, { useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/Card";
import { KeyRound, X, AlertCircle } from "lucide-react";
import { useToast } from "@/components/ui/Toast";

export const RecoveryModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { toast } = useToast();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleRecover = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (newPassword.length < 10) {
      setError("New password must be at least 10 characters long");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await api.auth.recover(email, code, newPassword);
      toast(res.message || "Account recovered successfully! Please sign in.", "success");
      onClose();
    } catch (err: any) {
      setError(err.message || "Invalid recovery code or account email");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <Card className="w-full max-w-md border-border bg-slate-900 shadow-2xl relative animate-in fade-in zoom-in-95">
        <button
          onClick={onClose}
          className="absolute right-4 top-4 text-muted-foreground hover:text-foreground"
        >
          <X className="w-4 h-4" />
        </button>

        <CardHeader className="space-y-1 text-center pb-4">
          <div className="mx-auto w-10 h-10 rounded-lg bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center mb-1">
            <KeyRound className="w-5 h-5 text-cyan-400" />
          </div>
          <CardTitle className="text-lg font-bold text-white">Emergency Account Recovery</CardTitle>
          <CardDescription className="text-xs text-muted-foreground">
            Provide one of your 8-digit recovery codes to reset your vault credentials.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleRecover} className="space-y-3.5">
            {error && (
              <div className="flex items-center gap-2 p-2.5 text-xs rounded-lg border border-red-500/30 bg-red-500/10 text-red-300">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-300">Account Email</label>
              <Input
                type="email"
                required
                placeholder="you@domain.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-300">One-Time Recovery Code</label>
              <Input
                type="text"
                required
                placeholder="K9F3-XP21-JD82"
                className="font-mono uppercase tracking-wider"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-300">New Master Password</label>
              <Input
                type="password"
                required
                placeholder="••••••••••••••••"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <div className="flex gap-2 pt-2">
              <Button type="button" variant="outline" className="flex-1" onClick={onClose} disabled={isSubmitting}>
                Cancel
              </Button>
              <Button type="submit" variant="default" className="flex-1" disabled={isSubmitting}>
                {isSubmitting ? "Resetting..." : "Reset Password"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
};
