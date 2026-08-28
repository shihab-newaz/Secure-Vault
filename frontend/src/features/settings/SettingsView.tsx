import React, { useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/features/auth/AuthContext";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/Card";
import { KeyRound, Download, Trash2, Shield, AlertTriangle, CheckCircle2 } from "lucide-react";
import { useToast } from "@/components/ui/Toast";

export const SettingsView: React.FC = () => {
  const { user, logout } = useAuth();
  const { toast } = useToast();

  // Password change state
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isChangingPass, setIsChangingPass] = useState(false);
  const [passError, setPassError] = useState<string | null>(null);

  // Account deletion state
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassError(null);

    if (newPassword !== confirmPassword) {
      setPassError("New passwords do not match");
      return;
    }
    if (newPassword.length < 10) {
      setPassError("New password must be at least 10 characters long");
      return;
    }

    setIsChangingPass(true);
    try {
      await api.auth.changePassword(oldPassword, newPassword);
      toast("Master password updated successfully", "success");
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err: any) {
      setPassError(err.message || "Failed to update password");
    } finally {
      setIsChangingPass(false);
    }
  };

  const handleExportData = () => {
    window.location.href = api.account.export();
    toast("Preparing GDPR data archive download...", "info");
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteError(null);
    setIsDeleting(true);

    try {
      await api.account.delete(deletePassword);
      toast("Account and all credentials permanently erased", "info");
      await logout();
    } catch (err: any) {
      setDeleteError(err.message || "Failed to erase account");
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Account Info */}
      <Card className="border-border bg-slate-900/60 shadow-lg">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-emerald-400" />
            <CardTitle className="text-base font-semibold text-white">Vault Profile & Security</CardTitle>
          </div>
          <CardDescription className="text-xs text-muted-foreground">
            Current account credentials and cryptographic status.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          <div className="flex justify-between py-1.5 border-b border-border/40">
            <span className="text-muted-foreground">Account Email</span>
            <span className="font-mono text-slate-300">{user?.email}</span>
          </div>
          <div className="flex justify-between py-1.5 border-b border-border/40">
            <span className="text-muted-foreground">Encryption Standard</span>
            <span className="font-mono text-emerald-400 font-semibold">AES-256-GCM (Application-Level)</span>
          </div>
          <div className="flex justify-between py-1.5 border-b border-border/40">
            <span className="text-muted-foreground">Password Hashing</span>
            <span className="font-mono text-cyan-400 font-semibold">Argon2id (OWASP ASVS Baseline)</span>
          </div>
          <div className="flex justify-between py-1.5">
            <span className="text-muted-foreground">Session Protection</span>
            <span className="font-mono text-slate-300">HttpOnly &bull; SameSite=Lax &bull; SHA-256 Token Hashing</span>
          </div>
        </CardContent>
      </Card>

      {/* Change Password */}
      <Card className="border-border bg-slate-900/60 shadow-lg">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-cyan-400" />
            <CardTitle className="text-base font-semibold text-white">Rotate Master Password</CardTitle>
          </div>
          <CardDescription className="text-xs text-muted-foreground">
            Changing your master password will re-hash credentials with Argon2id and rotate all sessions.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handlePasswordChange} className="space-y-3 max-w-md">
            {passError && (
              <div className="p-2.5 text-xs rounded-lg border border-red-500/30 bg-red-500/10 text-red-300">
                {passError}
              </div>
            )}
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-300">Current Password</label>
              <Input
                type="password"
                required
                value={oldPassword}
                onChange={(e) => setOldPassword(e.target.value)}
                disabled={isChangingPass}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-300">New Password (min 10 chars)</label>
              <Input
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={isChangingPass}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-300">Confirm New Password</label>
              <Input
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={isChangingPass}
              />
            </div>
            <Button type="submit" variant="cyber" size="sm" disabled={isChangingPass}>
              {isChangingPass ? "Updating..." : "Update Password"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* GDPR Data Portability & Erasure */}
      <Card className="border-border bg-slate-900/60 shadow-lg">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold text-white">GDPR-Aligned Privacy Controls</CardTitle>
          <CardDescription className="text-xs text-muted-foreground">
            Exercise data portability or permanently erase your personal data under Article 17 (Right to Erasure).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between p-3 rounded-lg border border-border/60 bg-slate-950/60">
            <div>
              <h5 className="text-xs font-medium text-slate-200">Data Portability (Export Vault)</h5>
              <p className="text-[11px] text-muted-foreground">
                Download a complete, structured JSON archive of your user profile, credentials metadata, and audit logs.
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={handleExportData} className="text-xs shrink-0">
              <Download className="w-3.5 h-3.5 mr-1.5" /> Export Data
            </Button>
          </div>

          <div className="flex items-center justify-between p-3 rounded-lg border border-red-500/20 bg-red-950/10">
            <div>
              <h5 className="text-xs font-medium text-red-300">Permanent Account Erasure</h5>
              <p className="text-[11px] text-red-400/80">
                Immediately cascades and irrevocably deletes your user record, all stored credentials, sessions, and recovery codes.
              </p>
            </div>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setShowDeleteModal(true)}
              className="text-xs shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5 mr-1.5" /> Delete Account
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Account Deletion Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <Card className="w-full max-w-md border-red-500/40 bg-slate-900 shadow-2xl animate-in zoom-in-95">
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-red-400" />
                <CardTitle className="text-base font-bold text-red-400">Irrevocable Account Deletion</CardTitle>
              </div>
              <CardDescription className="text-xs text-muted-foreground">
                This action is permanent and cannot be undone. All your encrypted secrets will be erased immediately.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleDeleteAccount} className="space-y-3.5">
                {deleteError && (
                  <div className="p-2.5 text-xs rounded border border-red-500/30 bg-red-500/10 text-red-300">
                    {deleteError}
                  </div>
                )}
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-300">Confirm Master Password</label>
                  <Input
                    type="password"
                    required
                    placeholder="••••••••••••••••"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    disabled={isDeleting}
                  />
                </div>
                <div className="flex gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="flex-1"
                    onClick={() => setShowDeleteModal(false)}
                    disabled={isDeleting}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant="destructive"
                    className="flex-1"
                    disabled={isDeleting}
                  >
                    {isDeleting ? "Erasing..." : "Permanently Erase Everything"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
};
