import React, { useState } from "react";
import { CredentialMetadata, CredentialType } from "@/lib/types";
import { Card, CardHeader, CardContent, CardFooter } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { CopyButton } from "./CopyButton";
import { RevealModal } from "./RevealModal";
import { Globe, Terminal, Key, Database, FileText, Eye, Trash2, Edit3 } from "lucide-react";
import { formatDate } from "@/lib/utils";

interface CredentialCardProps {
  credential: CredentialMetadata;
  onEdit: (cred: CredentialMetadata) => void;
  onDelete: (id: string) => void;
}

const TypeIcons: Record<CredentialType, React.ReactNode> = {
  website: <Globe className="w-4 h-4 text-emerald-400" />,
  application: <Terminal className="w-4 h-4 text-cyan-400" />,
  api: <Key className="w-4 h-4 text-amber-400" />,
  database: <Database className="w-4 h-4 text-purple-400" />,
  generic: <FileText className="w-4 h-4 text-slate-400" />,
};

const TypeBadges: Record<CredentialType, "emerald" | "cyan" | "amber" | "secondary"> = {
  website: "emerald",
  application: "cyan",
  api: "amber",
  database: "secondary",
  generic: "secondary",
};

export const CredentialCard: React.FC<CredentialCardProps> = ({
  credential,
  onEdit,
  onDelete,
}) => {
  const [revealField, setRevealField] = useState<string | null>(null);

  const renderMaskedField = (fieldName: string, label: string, allowReveal = false) => (
    <div className="flex items-center justify-between py-1.5 border-b border-border/40 last:border-0">
      <span className="text-xs text-muted-foreground font-medium">{label}</span>
      <div className="flex items-center gap-2">
        <span className="font-mono text-xs tracking-widest text-slate-400 select-none">
          ••••••••••
        </span>
        <CopyButton credentialId={credential.id} field={fieldName} />
        {allowReveal && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setRevealField(fieldName)}
            className="h-7 px-2 text-xs text-slate-300 hover:text-emerald-400"
            title="Reveal secret with password confirmation"
          >
            <Eye className="w-3 h-3 mr-1" /> View
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <>
      <Card className="hover:border-slate-700 transition-colors flex flex-col justify-between">
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-slate-950/80 border border-border">
                {TypeIcons[credential.type]}
              </div>
              <div>
                <h4 className="font-semibold text-sm text-foreground">{credential.name}</h4>
                <Badge variant={TypeBadges[credential.type]} className="text-[10px] mt-0.5 capitalize">
                  {credential.type}
                </Badge>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 text-muted-foreground hover:text-foreground"
                onClick={() => onEdit(credential)}
                title="Edit Credential"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 text-muted-foreground hover:text-red-400"
                onClick={() => onDelete(credential.id)}
                title="Delete Credential"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-1 text-xs">
          {/* Sensitive fields are strictly masked by default */}
          {credential.type === "website" && (
            <>
              {renderMaskedField("username", "Username")}
              {renderMaskedField("password", "Password", true)}
            </>
          )}

          {credential.type === "application" && (
            <>
              {renderMaskedField("username", "Username")}
              {renderMaskedField("password", "Password", true)}
              {renderMaskedField("license_key", "License Key", true)}
            </>
          )}

          {credential.type === "api" && (
            <>
              {renderMaskedField("api_key", "API Key")}
              {renderMaskedField("api_secret", "API Secret", true)}
            </>
          )}

          {credential.type === "database" && (
            <>
              {renderMaskedField("username", "DB User")}
              {renderMaskedField("password", "DB Password", true)}
            </>
          )}

          {credential.type === "generic" && (
            <>
              {renderMaskedField("username", "Identifier")}
              {renderMaskedField("secret", "Secret Value", true)}
            </>
          )}
        </CardContent>

        <CardFooter className="pt-2 border-t border-border/30 text-[11px] text-muted-foreground flex justify-between">
          <span>Updated {formatDate(credential.updated_at)}</span>
          <span className="font-mono text-[10px] text-slate-500">AES-256-GCM</span>
        </CardFooter>
      </Card>

      {revealField && (
        <RevealModal
          credentialId={credential.id}
          credentialName={credential.name}
          field={revealField}
          onClose={() => setRevealField(null)}
        />
      )}
    </>
  );
};
