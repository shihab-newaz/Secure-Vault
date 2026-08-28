import React, { useState, useEffect } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/Card";
import { Lock, Eye, EyeOff, X, AlertCircle, Clock, Copy, Check } from "lucide-react";
import { useToast } from "@/components/ui/Toast";

interface RevealModalProps {
  credentialId: string;
  credentialName: string;
  field: string;
  onClose: () => void;
}

const REVEAL_DURATION_SECONDS = 15;

export const RevealModal: React.FC<RevealModalProps> = ({
  credentialId,
  credentialName,
  field,
  onClose,
}) => {
  const { toast } = useToast();
  const [password, setPassword] = useState("");
  const [revealedValue, setRevealedValue] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(REVEAL_DURATION_SECONDS);
  const [error, setError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [copied, setCopied] = useState(false);

  // 15-second auto-remasking timer
  useEffect(() => {
    let interval: NodeJS.Timeout | null = null;

    if (revealedValue !== null) {
      interval = setInterval(() => {
        setSecondsLeft((prev) => {
          if (prev <= 1) {
            // Timer expired: Wipe secret from state immediately
            setRevealedValue(null);
            onClose();
            toast("Secret remasked automatically after 15s", "info");
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }

    return () => {
      if (interval) clearInterval(interval);
    };
  }, [revealedValue, onClose, toast]);

  const handleReveal = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsVerifying(true);

    try {
      const res = await api.credentials.reveal(credentialId, field, password);
      setRevealedValue(res.value);
      setSecondsLeft(REVEAL_DURATION_SECONDS);
    } catch (err: any) {
      setError(err.message || "Master password confirmation failed");
    } finally {
      setIsVerifying(false);
    }
  };

  const handleCopyRevealed = () => {
    if (!revealedValue) return;
    navigator.clipboard.writeText(revealedValue);
    setCopied(true);
    toast("Copied to clipboard", "success");
    setTimeout(() => setCopied(false), 2000);
  };

  const progressPercent = (secondsLeft / REVEAL_DURATION_SECONDS) * 100;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <Card className="w-full max-w-md border-border bg-slate-900 shadow-2xl relative animate-in fade-in zoom-in-95">
        <button
          onClick={onClose}
          className="absolute right-4 top-4 text-muted-foreground hover:text-foreground"
        >
          <X className="w-4 h-4" />
        </button>

        <CardHeader className="space-y-1 pb-4">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center">
              <Lock className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <CardTitle className="text-base font-semibold text-white">
                {revealedValue ? "Disclosed Secret" : "Confirm Master Password"}
              </CardTitle>
              <CardDescription className="text-xs text-muted-foreground">
                {credentialName} &bull; {field.replace("_", " ").toUpperCase()}
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {error && (
            <div className="flex items-center gap-2 p-2.5 text-xs rounded-lg border border-red-500/30 bg-red-500/10 text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          {revealedValue === null ? (
            <form onSubmit={handleReveal} className="space-y-3.5">
              <p className="text-xs text-slate-300">
                To prevent shoulder surfing and unauthorized disclosure, re-enter your vault master password to temporarily view this secret.
              </p>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-300">
                  Master Password
                </label>
                <Input
                  type="password"
                  required
                  autoFocus
                  placeholder="••••••••••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={isVerifying}
                />
              </div>

              <div className="flex gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1"
                  onClick={onClose}
                  disabled={isVerifying}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="cyber"
                  className="flex-1"
                  disabled={isVerifying}
                >
                  {isVerifying ? "Verifying..." : "Reveal Secret"}
                </Button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              {/* Countdown Progress Bar */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-amber-400 font-medium flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 animate-pulse" /> Auto-remasking in {secondsLeft}s
                  </span>
                  <span className="text-muted-foreground">{secondsLeft}s / 15s</span>
                </div>
                <div className="w-full bg-slate-950 rounded-full h-1.5 overflow-hidden border border-border">
                  <div
                    className="bg-gradient-to-r from-amber-500 to-emerald-400 h-full transition-all duration-1000 ease-linear"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>

              {/* Revealed Secret Container */}
              <div className="p-3 bg-slate-950 rounded-lg border border-emerald-500/40 font-mono text-sm break-all text-emerald-300 relative group">
                <span>{revealedValue}</span>
              </div>

              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="flex-1 text-xs"
                  onClick={handleCopyRevealed}
                >
                  {copied ? (
                    <span className="flex items-center gap-1.5 text-emerald-400">
                      <Check className="w-3.5 h-3.5" /> Copied
                    </span>
                  ) : (
                    <span className="flex items-center gap-1.5">
                      <Copy className="w-3.5 h-3.5" /> Copy
                    </span>
                  )}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="flex-1 text-xs"
                  onClick={() => {
                    setRevealedValue(null);
                    onClose();
                  }}
                >
                  <EyeOff className="w-3.5 h-3.5 mr-1.5" /> Mask & Close
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
