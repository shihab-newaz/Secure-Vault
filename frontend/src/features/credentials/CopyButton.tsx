import React, { useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Copy, Check, Loader2 } from "lucide-react";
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

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsCopying(true);

    try {
      const res = await api.credentials.copy(credentialId, field);
      await navigator.clipboard.writeText(res.value);
      setCopied(true);
      toast(`${field.replace("_", " ").toUpperCase()} copied to clipboard`, "success");

      setTimeout(() => {
        setCopied(false);
      }, 2000);
    } catch (err: any) {
      toast(err.message || "Failed to copy secret", "error");
    } finally {
      setIsCopying(false);
    }
  };

  return (
    <Button
      variant={variant}
      size="sm"
      onClick={handleCopy}
      disabled={isCopying}
      className="h-7 px-2 text-xs text-slate-300 hover:text-white"
      title={`Copy ${field}`}
    >
      {isCopying ? (
        <Loader2 className="w-3 h-3 animate-spin mr-1" />
      ) : copied ? (
        <Check className="w-3 h-3 text-emerald-400 mr-1" />
      ) : (
        <Copy className="w-3 h-3 mr-1 text-slate-400" />
      )}
      <span>{copied ? "Copied" : label}</span>
    </Button>
  );
};
