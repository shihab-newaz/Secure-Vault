import React, { useState } from "react";
import { api } from "@/lib/api";
import { scheduleClipboardClear } from "@/lib/desktop";
import { Button } from "@/components/ui/Button";
import { Copy, Check, Loader2, X } from "lucide-react";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";

interface CopyButtonProps {
  credentialId: string;
  field: string;
  label?: string;
  variant?: "ghost" | "cyber" | "outline";
}

// Invariant: The decrypted value is piped directly to navigator.clipboard.writeText.
// It is NEVER stored in React component state or rendered into the DOM tree.
export const CopyButton: React.FC<CopyButtonProps> = ({
  credentialId,
  field,
  label = "Copy",
  variant = "ghost",
}) => {
  const { toast } = useToast();
  const [isCopying, setIsCopying] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [password, setPassword] = useState("");

  const handleCopy = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCopying(true);

    try {
      const res = await api.credentials.copy(credentialId, field, password);
      await navigator.clipboard.writeText(res.value);
      scheduleClipboardClear();
      setCopied(true);
      setIsConfirming(false);
      toast(`${field.replace("_", " ").toUpperCase()} copied to clipboard`, "success");

      setTimeout(() => {
        setCopied(false);
      }, 2000);
    } catch (err: any) {
      toast(err.message || "Failed to copy secret", "error");
    } finally {
      setPassword("");
      setIsCopying(false);
    }
  };

  return <>
      <Button
        variant={variant}
        size="sm"
        onClick={(event) => { event.stopPropagation(); setIsConfirming(true); }}
        disabled={isCopying}
        className="h-7 px-2 text-xs text-slate-300 hover:text-white"
        title={`Copy ${field}`}
      >
        {copied ? <Check className="w-3 h-3 text-emerald-400 mr-1" /> : <Copy className="w-3 h-3 mr-1 text-slate-400" />}
        <span>{copied ? "Copied" : label}</span>
      </Button>

      {isConfirming && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={(event) => event.stopPropagation()}>
          <form onSubmit={handleCopy} className="w-full max-w-sm rounded-lg border border-border bg-slate-900 p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-white">Confirm password to copy</h3>
                <p className="mt-1 text-xs text-muted-foreground">SecureVault re-authenticates every plaintext disclosure.</p>
              </div>
              <button type="button" aria-label="Close" onClick={() => { setPassword(""); setIsConfirming(false); }}>
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>
            <Input
              type="password"
              required
              autoFocus
              autoComplete="current-password"
              aria-label="Account password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={isCopying}
            />
            <div className="flex gap-2">
              <Button type="button" variant="outline" className="flex-1" onClick={() => { setPassword(""); setIsConfirming(false); }} disabled={isCopying}>Cancel</Button>
              <Button type="submit" className="flex-1" disabled={isCopying}>
                {isCopying ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Copy className="w-3 h-3 mr-1" />}
                Copy
              </Button>
            </div>
          </form>
        </div>
      )}
    </>;
};
