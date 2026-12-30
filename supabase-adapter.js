/* 8bit Chess: kompatibilni adapter za Claude DB/User/Assets/Downloads API.
   Backend: Supabase (Postgres + Realtime + Storage + Anonymous Auth). */
(() => {
  'use strict';
  const cfg = window.EIGHTBIT_SUPABASE_CONFIG || {};
  const configured = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(cfg.url || '') &&
    typeof cfg.anonKey === 'string' && cfg.anonKey.length > 20 && !cfg.anonKey.includes('YOUR_');
  let client = null, ready = null, initError = null;
  const fail = (message) => { const e = new Error(message); e.code = 'backend_unavailable'; throw e; };
  const last = p => String(p).split('/').filter(Boolean).pop() || '';
  const normalize = p => String(p).split('/').filter(Boolean).join('/');
  const snap = (row, path) => ({
    id: last(path || row?.path || ''),
    exists: !!row,
    data: () => row ? structuredCloneSafe(row.data || {}) : undefined
  });
  const structuredCloneSafe = x => x == null ? x : JSON.parse(JSON.stringify(x));
  const childRows = async path => {
    const prefix = normalize(path) + '/';
    const { data, error } = await client.from('app_documents').select('path,data').like('path', prefix + '%');
    if (error) throw error;
    return (data || []).filter(r => r.path.slice(prefix.length).length > 0 && !r.path.slice(prefix.length).includes('/'));
  };
  let sdkLoading = null;
  async function loadSdk() {
    if (window.supabase?.createClient) return;
    if (!sdkLoading) sdkLoading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
      script.onload = () => window.supabase?.createClient ? resolve() : reject(new Error('Supabase SDK nije dostupan.'));
      script.onerror = () => reject(new Error('Ne mogu da preuzmem Supabase SDK.'));
      document.head.appendChild(script);
    });
    await sdkLoading;
  }
  async function ensure() {
    if (ready) return ready;
    ready = (async () => {
      if (!configured) fail('Supabase nije podešen. Izmeni www/supabase-config.js.');
      await loadSdk();
      client = window.supabase.createClient(cfg.url, cfg.anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
      });
      let { data: { session } = {}, error } = await client.auth.getSession();
      if (error) throw error;
      if (!session) {
        const result = await client.auth.signInAnonymously();
        if (result.error) throw result.error;
      }
      return client;
    })().catch(e => { initError = e; ready = null; throw e; });
    return ready;
  }
  class DocRef {
    constructor(path) { this.path = normalize(path); this.id = last(path); }
    async get() {
      await ensure();
      const { data, error } = await client.from('app_documents').select('path,data').eq('path', this.path).maybeSingle();
      if (error) throw error;
      return snap(data, this.path);
    }
    async set(value) {
      await ensure();
      const current = await this.get();
      const payload = { data: value || {}, updated_at: new Date().toISOString() };
      let result;
      if (current.exists) {
        // Preserve the original owner so RLS can distinguish match host and guest.
        result = await client.from('app_documents').update(payload).eq('path', this.path);
      } else {
        const { data: authData, error: authError } = await client.auth.getUser();
        if (authError || !authData?.user) throw authError || new Error('Nedostaje Supabase sesija.');
        result = await client.from('app_documents').insert({ path: this.path, ...payload, owner_uid: authData.user.id });
      }
      if (result.error) throw result.error;
    }
    async update(patch) {
      await ensure();
      const current = await this.get();
      if (!current.exists) throw new Error('Dokument ne postoji: ' + this.path);
      const merge = (a, b) => {
        const out = { ...(a || {}) };
        for (const [k, v] of Object.entries(b || {})) {
          out[k] = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])
            ? merge(out[k], v) : v;
        }
        return out;
      };
      const { error } = await client.from('app_documents').update({ data: merge(current.data(), patch), updated_at: new Date().toISOString() }).eq('path', this.path);
      if (error) throw error;
    }
    async delete() {
      await ensure();
      const { error } = await client.from('app_documents').delete().eq('path', this.path);
      if (error) throw error;
    }
    onSnapshot(next, errorCb) {
      let active = true, channel = null;
      const refresh = async () => {
        try { const s = await this.get(); if (active) next(s); }
        catch (e) { if (active && errorCb) errorCb(e); }
      };
      ensure().then(() => {
        if (!active) return;
        channel = client.channel('doc:' + this.path + ':' + Math.random().toString(36).slice(2))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'app_documents', filter: 'path=eq.' + this.path }, refresh)
          .subscribe();
        refresh();
      }).catch(e => { if (active && errorCb) errorCb(e); });
      return () => { active = false; if (channel) client.removeChannel(channel); };
    }
    async acquire({ holder, ttlMs = 3000 } = {}) {
      await ensure();
      const { data, error } = await client.rpc('acquire_8bit_lock', {
        p_path: this.path, p_holder: String(holder || ''), p_ttl_ms: Math.max(1000, Math.min(30000, Number(ttlMs) || 3000))
      });
      if (error) throw error;
      return { acquired: data === true };
    }
  }
  class CollectionRef {
    constructor(path, order = null, max = null) { this.path = normalize(path); this.order = order; this.max = max; }
    doc(id) { return new DocRef(this.path + '/' + (id || ('d' + crypto.randomUUID().replace(/-/g, '')))); }
    orderBy(field, direction = 'asc') { return new CollectionRef(this.path, { field, direction }, this.max); }
    limit(n) { return new CollectionRef(this.path, this.order, Number(n)); }
    async get() {
      await ensure();
      let rows = await childRows(this.path);
      if (this.order) { const f = this.order.field; const sign = this.order.direction === 'desc' ? -1 : 1; rows.sort((a,b) => sign * ((Number(a.data?.[f] || 0)) - (Number(b.data?.[f] || 0)))); }
      if (this.max) rows = rows.slice(0, this.max);
      return { docs: rows.map(r => snap(r, r.path)) };
    }
    onSnapshot(next, errorCb) {
      let active = true, channel = null, timer = null, busy = false;
      const refresh = async () => {
        if (!active || busy) return;
        busy = true;
        try { const q = await this.get(); if (active) next(q); }
        catch (e) { if (active && errorCb) errorCb(e); }
        finally { busy = false; }
      };
      ensure().then(() => {
        if (!active) return;
        channel = client.channel('collection:' + this.path + ':' + Math.random().toString(36).slice(2))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'app_documents' }, refresh)
          .subscribe();
        refresh();
        // Polling is a fallback for missed Realtime notifications and supports nested paths.
        timer = setInterval(refresh, 12000);
      }).catch(e => { if (active && errorCb) errorCb(e); });
      return () => { active = false; if (timer) clearInterval(timer); if (channel) client.removeChannel(channel); };
    }
  }
  const db = { doc: path => new DocRef(path), collection: path => new CollectionRef(path) };
  const assets = {
    async upload(file) {
      await ensure();
      const id = crypto.randomUUID().replace(/-/g, '') + '-' + String(file.name || 'file').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-70);
      const { error } = await client.storage.from('club-files').upload(id, file, { contentType: file.type || 'application/octet-stream', upsert: false });
      if (error) throw error;
      return { id, contentType: file.type || 'application/octet-stream' };
    },
    async delete(id) {
      await ensure();
      const { error } = await client.storage.from('club-files').remove([String(id)]);
      if (error) throw error;
    },
    async url(id) {
      await ensure();
      const { data, error } = await client.storage.from('club-files').createSignedUrl(String(id), 3600);
      if (error) throw error;
      return data.signedUrl;
    }
  };
  const downloads = {
    async save({ filename, data }) {
      const blob = data instanceof Blob ? data : new Blob([data]);
      const url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = filename || 'download'; a.style.display = 'none';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
  };
  window.__eightbitFileUrl = id => configured ? (cfg.url.replace(/\/$/, '') + '/storage/v1/object/public/club-files/' + encodeURIComponent(id)) : '';
  window.__eightbitBackendStatus = () => ({ configured, connected: !!client, error: initError?.message || null });
  window.claude = window.claude || {};
  window.claude.use = async name => {
    try {
      await ensure();
      if (name === 'db') return db;
      if (name === 'user') return { id: async () => { const { data, error } = await client.auth.getUser(); if (error) throw error; return data.user.id; } };
      if (name === 'assets') return assets;
      if (name === 'downloads') return downloads;
      return null;
    } catch (e) { initError = e; return null; }
  };
  // Silent warm-up: the chess UI remains usable locally if the backend is offline.
  if (configured) ensure().catch(() => {});
})();
