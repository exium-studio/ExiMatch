import React, { useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import type { UserPublic } from '../lib/types';
import { apiRequest } from '../utils/api';

interface AuthModalProps {
  isOpen: boolean;
  needsAdminBootstrap: boolean;
  onClose: () => void;
  onSuccess: (user: UserPublic) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  needsAdminBootstrap,
  onClose,
  onSuccess,
}) => {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('Admin Panitia');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (!isOpen) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = needsAdminBootstrap ? '/api/auth/bootstrap-admin' : '/api/auth/login';
      const payload = needsAdminBootstrap
        ? { email, name, password }
        : { email, password };
      const res = await apiRequest<{ user: UserPublic }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      onSuccess(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke sistem.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="poster-card w-full max-w-md rounded-2xl p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <div className="flex items-center gap-2 text-[#E0A92E] text-xs font-semibold tracking-wider uppercase mb-1">
              <ShieldCheck className="w-4 h-4" />
              <span>{needsAdminBootstrap ? 'Klaim Admin Pertama' : 'Akses Panitia & Wasit'}</span>
            </div>
            <h2 id="auth-modal-title" className="font-display text-3xl font-bold tracking-wide text-white uppercase">
              {needsAdminBootstrap ? 'Buat Akun Admin Turnamen' : 'Masuk ke Konsol'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog login"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-cyan-100/70 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {needsAdminBootstrap && (
          <p className="text-sm text-cyan-100/80 mb-4 leading-relaxed">
            Belum ada akun admin terdaftar. Daftarkan akun admin utama untuk mengelola drawing, kategori, jadwal, dan akun wasit.
          </p>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {needsAdminBootstrap && (
            <div>
              <label htmlFor="auth-name" className="block text-xs font-medium text-cyan-100/80 mb-1.5">
                Nama Panitia
              </label>
              <input
                id="auth-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full min-h-[48px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3.5 text-white placeholder-cyan-200/40 focus:outline-none focus:border-[#6FF3F0]"
                placeholder="Nama lengkap admin"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-cyan-100/80 mb-1.5">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full min-h-[48px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3.5 text-white placeholder-cyan-200/40 focus:outline-none focus:border-[#6FF3F0]"
              placeholder="panitia@banisarbinicup.id"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-medium text-cyan-100/80 mb-1.5">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={6}
              autoComplete={needsAdminBootstrap ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full min-h-[48px] rounded-xl bg-[#042430] border border-cyan-400/25 px-3.5 text-white placeholder-cyan-200/40 focus:outline-none focus:border-[#6FF3F0]"
              placeholder="Minimal 6 karakter"
            />
          </div>

          {error && (
            <div role="alert" className="rounded-xl bg-red-950/60 border border-red-400/40 px-3.5 py-2.5 text-sm text-red-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[48px] rounded-xl bg-[#E0A92E] hover:bg-[#F3C44E] text-[#042836] font-bold text-base transition-colors disabled:opacity-60 cursor-pointer"
          >
            {loading
              ? 'Memproses...'
              : needsAdminBootstrap
                ? 'Simpan & Masuk sebagai Admin'
                : 'Masuk'}
          </button>
        </form>
      </div>
    </div>
  );
};
