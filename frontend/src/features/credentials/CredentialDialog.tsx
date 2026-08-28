import React, { useState, useEffect } from "react";
import { CredentialMetadata, CredentialType } from "@/lib/types";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { X, Lock } from "lucide-react";
import { useToast } from "@/components/ui/Toast";

interface CredentialDialogProps {
  initialData?: CredentialMetadata | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

const DB_ENGINES = [
  "PostgreSQL",
  "MySQL",
  "MariaDB",
  "Microsoft SQL Server",
  "Oracle",
  "MongoDB",
  "Other",
];

const SECRET_FIELDS: Record<CredentialType, string[]> = {
  website: ["password"],
  application: ["password", "license_key"],
  api: ["api_key", "api_secret"],
  database: ["password"],
  generic: ["secret"],
};

export const CredentialDialog: React.FC<CredentialDialogProps> = ({
  initialData,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { toast } = useToast();
  const [type, setType] = useState<CredentialType>("website");
  const [name, setName] = useState("");
  const [payload, setPayload] = useState<Record<string, any>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialData) {
      setType(initialData.type);
      setName(initialData.name);
      // Fetch details
      api.credentials.get(initialData.id).then((res) => {
        const editablePayload = { ...(res.payload || {}) };
        for (const field of SECRET_FIELDS[initialData.type]) {
          delete editablePayload[field];
        }
        setPayload(editablePayload);
      }).catch((err) => {
        setError(err.message);
      });
    } else {
      setType("website");
      setName("");
      setPayload({});
      setError(null);
    }
  }, [initialData, isOpen]);

  if (!isOpen) return null;

  const handleFieldChange = (key: string, val: any) => {
    setPayload((prev) => ({ ...prev, [key]: val }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      if (initialData) {
        await api.credentials.update(initialData.id, type, name, payload);
        toast("Credential updated securely", "success");
      } else {
        await api.credentials.create(type, name, payload);
        toast("Encrypted credential added to vault", "success");
      }
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message || "Failed to save credential");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <Card className="w-full max-w-lg border-border bg-slate-900 shadow-2xl relative max-h-[90vh] overflow-y-auto">
        <button
          onClick={onClose}
          className="absolute right-4 top-4 text-muted-foreground hover:text-foreground"
        >
          <X className="w-4 h-4" />
        </button>

        <CardHeader className="pb-4">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center">
              <Lock className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <CardTitle className="text-base font-semibold text-white">
                {initialData ? "Edit Encrypted Credential" : "Store New Secret Credential"}
              </CardTitle>
              <CardDescription className="text-xs text-muted-foreground">
                {initialData
                  ? "Leave secret fields blank to keep their current encrypted values."
                  : "Payload fields are encrypted on the server with AES-256-GCM before storage."}
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="p-3 text-xs rounded-lg border border-red-500/30 bg-red-500/10 text-red-300">
                {error}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-300">Credential Type</label>
                <select
                  className="flex h-9 w-full rounded-md border border-border bg-slate-950 px-3 py-1 text-sm text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-emerald-500"
                  value={type}
                  disabled={!!initialData}
                  onChange={(e) => {
                    setType(e.target.value as CredentialType);
                    setPayload({});
                  }}
                >
                  <option value="website">Website</option>
                  <option value="application">Application</option>
                  <option value="api">API Key / Token</option>
                  <option value="database">Database</option>
                  <option value="generic">Generic Secret</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-300">Friendly Name</label>
                <Input
                  required
                  placeholder="e.g. GitHub, AWS Prod, Postgres DB"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
            </div>

            {/* Dynamic Type Fields */}
            {type === "website" && (
              <div className="space-y-3 pt-2 border-t border-border/40">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">Website URL</label>
                  <Input
                    type="url"
                    placeholder="https://example.com"
                    value={payload.url || ""}
                    onChange={(e) => handleFieldChange("url", e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-300">Username / Email</label>
                    <Input
                      placeholder="octocat"
                      value={payload.username || ""}
                      onChange={(e) => handleFieldChange("username", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-300">Password</label>
                    <Input
                      type="password"
                      aria-label="Password"
                      placeholder="••••••••"
                      value={payload.password || ""}
                      onChange={(e) => handleFieldChange("password", e.target.value)}
                    />
                  </div>
                </div>
              </div>
            )}

            {type === "application" && (
              <div className="space-y-3 pt-2 border-t border-border/40">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-300">Username</label>
                    <Input
                      placeholder="admin"
                      value={payload.username || ""}
                      onChange={(e) => handleFieldChange("username", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-300">Password</label>
                    <Input
                      type="password"
                      placeholder="••••••••"
                      value={payload.password || ""}
                      onChange={(e) => handleFieldChange("password", e.target.value)}
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">License Key</label>
                  <Input
                    placeholder="XXXX-XXXX-XXXX-XXXX"
                    value={payload.license_key || ""}
                    onChange={(e) => handleFieldChange("license_key", e.target.value)}
                  />
                </div>
              </div>
            )}

            {type === "api" && (
              <div className="space-y-3 pt-2 border-t border-border/40">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-300">Provider</label>
                    <Input
                      placeholder="e.g. OpenAI, Stripe, AWS"
                      value={payload.provider || ""}
                      onChange={(e) => handleFieldChange("provider", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-300">Endpoint</label>
                    <Input
                      placeholder="https://api.example.com/v1"
                      value={payload.endpoint || ""}
                      onChange={(e) => handleFieldChange("endpoint", e.target.value)}
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">API Key / Token</label>
                  <Input
                    placeholder="pk_live_..."
                    value={payload.api_key || ""}
                    onChange={(e) => handleFieldChange("api_key", e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">API Secret</label>
                  <Input
                    type="password"
                    placeholder="sk_live_..."
                    value={payload.api_secret || ""}
                    onChange={(e) => handleFieldChange("api_secret", e.target.value)}
                  />
                </div>
              </div>
            )}

            {type === "database" && (
              <div className="space-y-3 pt-2 border-t border-border/40">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-300">Database Engine</label>
                    <select
                      className="flex h-9 w-full rounded-md border border-border bg-slate-950 px-3 py-1 text-sm text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-emerald-500"
                      value={payload.engine || "PostgreSQL"}
                      onChange={(e) => handleFieldChange("engine", e.target.value)}
                    >
                      {DB_ENGINES.map((eng) => (
                        <option key={eng} value={eng}>{eng}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-300">Database Name</label>
                    <Input
                      placeholder="production_db"
                      value={payload.database_name || ""}
                      onChange={(e) => handleFieldChange("database_name", e.target.value)}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2 space-y-1">
                    <label className="text-xs font-medium text-slate-300">Host</label>
                    <Input
                      placeholder="db.example.internal"
                      value={payload.host || ""}
                      onChange={(e) => handleFieldChange("host", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-300">Port</label>
                    <Input
                      type="number"
                      placeholder="5432"
                      value={payload.port || ""}
                      onChange={(e) => handleFieldChange("port", parseInt(e.target.value, 10))}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-300">Username</label>
                    <Input
                      placeholder="postgres"
                      value={payload.username || ""}
                      onChange={(e) => handleFieldChange("username", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-300">Password</label>
                    <Input
                      type="password"
                      placeholder="••••••••"
                      value={payload.password || ""}
                      onChange={(e) => handleFieldChange("password", e.target.value)}
                    />
                  </div>
                </div>
              </div>
            )}

            {type === "generic" && (
              <div className="space-y-3 pt-2 border-t border-border/40">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">Identifier / Username (Optional)</label>
                  <Input
                    placeholder="account_id"
                    value={payload.username || ""}
                    onChange={(e) => handleFieldChange("username", e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">Secret Data</label>
                  <Input
                    type="password"
                    placeholder="Confidential string or passkey"
                    value={payload.secret || ""}
                    onChange={(e) => handleFieldChange("secret", e.target.value)}
                  />
                </div>
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-300">Notes (Encrypted)</label>
              <textarea
                className="flex min-h-[60px] w-full rounded-md border border-border bg-slate-950 px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-emerald-500"
                placeholder="Optional notes or context..."
                value={payload.notes || ""}
                onChange={(e) => handleFieldChange("notes", e.target.value)}
              />
            </div>

            <div className="flex gap-2 pt-2">
              <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="default" className="flex-1" disabled={isSubmitting}>
                {isSubmitting ? "Encrypting & Storing..." : initialData ? "Save Changes" : "Save Credential"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
};
