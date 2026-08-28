import React, { useState, useEffect, useMemo } from "react";
import { CredentialMetadata, CredentialType } from "@/lib/types";
import { api } from "@/lib/api";
import { CredentialCard } from "./CredentialCard";
import { CredentialDialog } from "./CredentialDialog";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Plus, Search, ShieldAlert, KeyRound, Filter } from "lucide-react";
import { useToast } from "@/components/ui/Toast";

const FILTER_TYPES: { label: string; value: CredentialType | "all" }[] = [
  { label: "All Items", value: "all" },
  { label: "Websites", value: "website" },
  { label: "Applications", value: "application" },
  { label: "API Keys", value: "api" },
  { label: "Databases", value: "database" },
  { label: "Generic", value: "generic" },
];

export const CredentialList: React.FC = () => {
  const { toast } = useToast();
  const [credentials, setCredentials] = useState<CredentialMetadata[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedType, setSelectedType] = useState<CredentialType | "all">("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingCredential, setEditingCredential] = useState<CredentialMetadata | null>(null);

  const fetchCredentials = async () => {
    setIsLoading(true);
    try {
      const res = await api.credentials.list();
      setCredentials(res.credentials || []);
    } catch (err: any) {
      toast(err.message || "Failed to load credentials", "error");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchCredentials();
  }, []);

  const handleDelete = async (id: string) => {
    if (!window.confirm("Are you sure you want to permanently delete this credential?")) return;
    try {
      await api.credentials.delete(id);
      toast("Credential deleted successfully", "success");
      setCredentials((prev) => prev.filter((c) => c.id !== id));
    } catch (err: any) {
      toast(err.message || "Failed to delete credential", "error");
    }
  };

  const filteredCredentials = useMemo(() => {
    return credentials.filter((c) => {
      const matchesType = selectedType === "all" || c.type === selectedType;
      const matchesQuery =
        searchQuery.trim() === "" ||
        c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.type.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesType && matchesQuery;
    });
  }, [credentials, selectedType, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Top action toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search credentials by name or type..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 bg-slate-900/80 border-border"
          />
        </div>

        <Button
          onClick={() => {
            setEditingCredential(null);
            setDialogOpen(true);
          }}
          className="flex items-center gap-1.5 shadow-md shadow-emerald-950/40"
        >
          <Plus className="w-4 h-4" /> Add Credential
        </Button>
      </div>

      {/* Filter pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
        {FILTER_TYPES.map((t) => (
          <button
            key={t.value}
            onClick={() => setSelectedType(t.value)}
            className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
              selectedType === t.value
                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                : "bg-slate-900/60 text-muted-foreground border border-border/60 hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Grid of credentials */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-44 rounded-xl border border-border/60 bg-slate-900/40 animate-pulse"
            />
          ))}
        </div>
      ) : filteredCredentials.length === 0 ? (
        <div className="text-center py-16 border border-dashed border-border/60 rounded-xl bg-slate-900/20 p-8">
          <KeyRound className="w-10 h-10 mx-auto text-muted-foreground mb-3 opacity-60" />
          <h4 className="text-base font-semibold text-foreground">No Credentials Found</h4>
          <p className="text-xs text-muted-foreground max-w-sm mx-auto mt-1 mb-4">
            {searchQuery || selectedType !== "all"
              ? "No items match your active search filter."
              : "Your vault is currently empty. Add your first encrypted credential above."}
          </p>
          <Button
            variant="cyber"
            size="sm"
            onClick={() => {
              setEditingCredential(null);
              setDialogOpen(true);
            }}
          >
            <Plus className="w-3.5 h-3.5 mr-1" /> Store First Secret
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredCredentials.map((cred) => (
            <CredentialCard
              key={cred.id}
              credential={cred}
              onEdit={(c) => {
                setEditingCredential(c);
                setDialogOpen(true);
              }}
              onDelete={handleDelete}
            />
          ))}
        </div>
      )}

      {dialogOpen && (
        <CredentialDialog
          isOpen={dialogOpen}
          initialData={editingCredential}
          onClose={() => setDialogOpen(false)}
          onSuccess={fetchCredentials}
        />
      )}
    </div>
  );
};
