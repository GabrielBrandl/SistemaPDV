import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';
import { useAuthStore } from '../store/auth';
import { apiErrorMessage } from '../lib/saas-ui';

type PlatformMe = {
  id: string;
  email: string;
  name: string;
  role: string;
};

export function PlatformAccountPage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const setAuth = useAuthStore((s) => s.setAuth);
  const token = useAuthStore((s) => s.token);
  const refreshToken = useAuthStore((s) => s.refreshToken);
  const tenant = useAuthStore((s) => s.tenant);
  const logout = useAuthStore((s) => s.logout);

  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const { data } = useQuery({
    queryKey: ['platform-me'],
    queryFn: async () => (await api.get('/platform/me')).data as PlatformMe,
  });

  const mutation = useMutation({
    mutationFn: async () =>
      (
        await api.patch('/platform/credentials', {
          current_password: currentPassword,
          name: name.trim() || undefined,
          email: email.trim() || undefined,
          new_password: newPassword || undefined,
        })
      ).data as PlatformMe & { reauth?: boolean },
    onSuccess: (result) => {
      setErr('');
      setCurrentPassword('');
      setNewPassword('');
      if (result.reauth) {
        logout();
        navigate('/login', { replace: true });
        return;
      }
      if (token && user) {
        setAuth(
          token,
          { ...user, name: result.name, email: result.email },
          tenant,
          refreshToken,
        );
      }
      setMsg('Credenciais atualizadas');
    },
    onError: (e) => {
      setMsg('');
      setErr(apiErrorMessage(e, 'Não foi possível trocar as credenciais'));
    },
  });

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-100">Conta SuperAdmin</h2>
        <p className="mt-1 text-sm text-slate-400">
          Troque o e-mail e a senha de acesso à plataforma
        </p>
      </div>

      {msg && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-sm text-emerald-300">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-300">
          {err}
        </div>
      )}

      <form
        className="space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
      >
        <label className="block text-sm text-slate-300">
          Nome
          <input
            value={name || data?.name || ''}
            onChange={(e) => setName(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2"
          />
        </label>
        <label className="block text-sm text-slate-300">
          E-mail
          <input
            type="email"
            value={email || data?.email || ''}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2"
          />
        </label>
        <label className="block text-sm text-slate-300">
          Senha atual
          <input
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2"
          />
        </label>
        <label className="block text-sm text-slate-300">
          Nova senha
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            minLength={8}
            placeholder="Deixe em branco para manter a senha atual"
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2"
          />
        </label>
        <button
          type="submit"
          disabled={mutation.isPending}
          className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-900 disabled:opacity-50"
        >
          {mutation.isPending ? 'Salvando...' : 'Salvar credenciais'}
        </button>
      </form>
    </div>
  );
}
