// Supabase bootstrap with fail-fast guards
window.PumpPilot = window.PumpPilot || {};

(function(){
  const saved = JSON.parse(localStorage.getItem('pp_env') || '{}');
  const SUPABASE_URL = saved.url || '';
  const SUPABASE_ANON_KEY = saved.anon || '';

  const envWarning = document.getElementById('envWarning');

  function guardEnv(){
    const ok = SUPABASE_URL && SUPABASE_ANON_KEY;
    if(!ok){
      envWarning?.classList.remove('hidden');
      console.warn('Supabase ENV missing: set in Settings > Environment');
    } else {
      envWarning?.classList.add('hidden');
    }
    return ok;
  }

  function createClient(){
    if(!guardEnv()) return null;
    try {
      const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      });
      return client;
    } catch (e){
      console.error('Failed to init Supabase client', e);
      return null;
    }
  }

  window.PumpPilot.supabaseEnv = { SUPABASE_URL, SUPABASE_ANON_KEY };
  window.PumpPilot.getClient = createClient;
  window.PumpPilot.guardEnv = guardEnv;
})();
