import React, { useState, useEffect } from "react";
import { api } from "@/lib/api";
import { AuditEvent } from "@/lib/types";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ShieldCheck, RefreshCw, AlertTriangle, Key, Terminal, Download } from "lucide-react";
import { formatDate } from "@/lib/utils";
import { useToast } from "@/components/ui/Toast";

export const AuditLogTable: React.FC = () => {
  const { toast } = useToast();
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const fetchEvents = async () => {
    setIsLoading(true);
    try {
      const res = await api.audit.list(100, 0);
      setEvents(res.audit_events || []);
    } catch (err: any) {
      toast(err.message || "Failed to load audit logs", "error");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchEvents();
  }, []);

  const getEventBadge = (type: string) => {
    switch (type) {
      case "LOGIN_SUCCESS":
      case "CREDENTIAL_CREATED":
        return <Badge variant="emerald">{type}</Badge>;
      case "LOGIN_FAILED":
      case "SECRET_REVEAL_FAILED":
        return <Badge variant="destructive">{type}</Badge>;
      case "SECRET_COPIED":
        return <Badge variant="cyan">{type}</Badge>;
      case "SECRET_REVEALED":
        return <Badge variant="amber">{type}</Badge>;
      case "RECOVERY_CODE_USED":
      case "PASSWORD_CHANGED":
        return <Badge variant="secondary">{type}</Badge>;
      case "ACCOUNT_EXPORTED":
      case "ACCOUNT_DELETED":
        return <Badge variant="outline">{type}</Badge>;
      default:
        return <Badge variant="secondary">{type}</Badge>;
    }
  };

  return (
    <Card className="border-border bg-slate-900/60 shadow-xl">
      <CardHeader className="flex flex-row items-center justify-between pb-4">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <CardTitle className="text-lg font-bold text-white">Immutable Security Audit Trail</CardTitle>
          </div>
          <CardDescription className="text-xs text-muted-foreground mt-1">
            Real-time record of security-critical actions, credential disclosures, and session authentications.
          </CardDescription>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={fetchEvents}
          disabled={isLoading}
          className="text-xs flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} /> Refresh
        </Button>
      </CardHeader>

      <CardContent>
        {isLoading ? (
          <div className="space-y-3 py-6">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-10 rounded bg-slate-950/60 border border-border animate-pulse" />
            ))}
          </div>
        ) : events.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground text-sm">
            No audit events recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border/60 text-muted-foreground uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="py-2.5 px-3">Timestamp</th>
                  <th className="py-2.5 px-3">Event Type</th>
                  <th className="py-2.5 px-3">Client IP</th>
                  <th className="py-2.5 px-3">Sanitized Context Metadata</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/30">
                {events.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-950/40 transition-colors">
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                      {formatDate(ev.created_at)}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {getEventBadge(ev.event_type)}
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-300 whitespace-nowrap">
                      {ev.ip_address || "127.0.0.1"}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-mono text-[11px] text-slate-300 bg-slate-950/80 p-1.5 rounded border border-border/40 inline-block max-w-lg truncate">
                        {JSON.stringify(ev.metadata)}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
};
