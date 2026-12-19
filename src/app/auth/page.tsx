'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { getSupabase } from '@/lib/supabase/client';
import { Panel } from '@/components/ui/Panel';

type Tab = 'login' | 'signup';

export default function AuthPage() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    const sb = getSupabase();
    if (!sb) return setError('Supabase n’est pas configuré.');
    setBusy(true);
    try {
      if (tab === 'signup') {
        if (!/^[A-Za-z0-9_-]{3,16}$/.test(username)) {
          throw new Error('Pseudo : 3 à 16 caractères (lettres, chiffres, _ et -).');
        }
        const { data: available, error: e1 } = await sb.rpc('username_available', { p_username: username });
        if (e1) throw e1;
        if (!available) throw new Error('Ce pseudo est déjà pris.');
        const { data, error: e2 } = await sb.auth.signUp({
          email,
          password,
          options: { data: { username }, emailRedirectTo: `${window.location.origin}/profile` },
        });
        if (e2) throw e2;
        if (!data.session) {
          setInfo('Compte créé ! Vérifiez votre boîte mail pour confirmer votre adresse, puis connectez-vous.');
          setTab('login');
        } else {
          router.push('/arsenal');
        }
      } else {
        const { error: e3 } = await sb.auth.signInWithPassword({ email, password });
        if (e3) throw e3;
        router.push('/play');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg === 'Invalid login credentials' ? 'Identifiants invalides.' : msg);
    } finally {
      setBusy(false);
    }
  };

  const resetPassword = async () => {
    const sb = getSupabase();
    if (!sb || !email) return setError('Saisissez votre email d’abord.');
    const { error: err } = await sb.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/profile` });
    if (err) setError(err.message);
    else setInfo('Un lien de réinitialisation a été envoyé.');
  };

  return (
    <div className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-md flex-col justify-center px-4 py-12">
      <h1 className="neon-text mb-8 text-center font-display text-3xl font-black uppercase tracking-widest">
        Accès Nexus
      </h1>
      <Panel>
        <div className="mb-6 grid grid-cols-2 border border-white/10">
          {(['login', 'signup'] as Tab[]).map((t) => (
            <button
              key={t}
              onClick={() => { setTab(t); setError(null); }}
              className={`py-2 font-display text-xs uppercase tracking-widest transition ${tab === t ? 'bg-cyan-neon text-void' : 'text-slate-400 hover:text-white'}`}
            >
              {t === 'login' ? 'Connexion' : 'Inscription'}
            </button>
          ))}
        </div>
        <form onSubmit={submit} className="space-y-4">
          {tab === 'signup' && (
            <div>
              <label className="label-neon" htmlFor="username">Pseudo de combat</label>
              <input id="username" className="input-neon" value={username} onChange={(e) => setUsername(e.target.value)} maxLength={16} required placeholder="NeoRunner" autoComplete="nickname" />
            </div>
          )}
          <div>
            <label className="label-neon" htmlFor="email">Email</label>
            <input id="email" type="email" className="input-neon" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="pilote@nexus.io" autoComplete="email" />
          </div>
          <div>
            <label className="label-neon" htmlFor="password">Mot de passe</label>
            <input id="password" type="password" className="input-neon" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} autoComplete={tab === 'login' ? 'current-password' : 'new-password'} />
          </div>
          {error && <p className="border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
          {info && <p className="border border-acid/40 bg-acid/10 px-3 py-2 text-sm text-acid">{info}</p>}
          <button className="btn-neon w-full" disabled={busy}>
            {busy ? 'Transmission…' : tab === 'login' ? 'Se connecter' : 'Créer mon pilote'}
          </button>
          {tab === 'login' && (
            <button type="button" onClick={resetPassword} className="w-full text-center text-sm text-slate-500 hover:text-cyan-neon">
              Mot de passe oublié ?
            </button>
          )}
        </form>
      </Panel>
    </div>
  );
}
