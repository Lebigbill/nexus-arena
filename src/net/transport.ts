'use client';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { getSupabase } from '@/lib/supabase/client';
import type { PeerMeta } from './protocol';

export type ConnStatus = 'connecting' | 'connected' | 'reconnecting' | 'error';

/** Abstraction du canal temps réel : Supabase Realtime (en ligne) ou BroadcastChannel (local). */
export interface Transport {
  readonly kind: 'supabase' | 'local';
  connect(meta: PeerMeta): Promise<void>;
  track(meta: PeerMeta): void;
  send(event: string, payload: unknown): void;
  onMessage(cb: (event: string, payload: unknown) => void): void;
  onPresence(cb: (metas: PeerMeta[]) => void): void;
  onStatus(cb: (s: ConnStatus) => void): void;
  /** Mesure du temps aller-retour vers le serveur (ms). */
  measurePing(): Promise<number>;
  close(): void;
}

export const NET_EVENTS = ['tick', 'room'] as const;

// ------------------------------------------------------------------ Supabase

export class SupabaseTransport implements Transport {
  readonly kind = 'supabase' as const;
  private ch: RealtimeChannel | null = null;
  private pingCh: RealtimeChannel | null = null;
  private meta: PeerMeta | null = null;
  private msgCb: (e: string, p: unknown) => void = () => {};
  private presCb: (m: PeerMeta[]) => void = () => {};
  private statusCb: (s: ConnStatus) => void = () => {};
  private everConnected = false;

  constructor(private code: string, private selfId: string) {}

  connect(meta: PeerMeta) {
    const sb = getSupabase();
    if (!sb) return Promise.reject(new Error('Supabase non configuré'));
    this.meta = meta;
    const ch = sb.channel(`nexus:${this.code}`, {
      config: { broadcast: { self: false, ack: false }, presence: { key: this.selfId } },
    });
    NET_EVENTS.forEach((ev) => ch.on('broadcast', { event: ev }, ({ payload }) => this.msgCb(ev, payload)));
    ch.on('presence', { event: 'sync' }, () => {
      const state = ch.presenceState<PeerMeta>();
      const metas: PeerMeta[] = [];
      Object.values(state).forEach((arr) => {
        // plusieurs connexions pour une même clé : on garde la plus récente
        const last = arr[arr.length - 1];
        if (last) metas.push(last as unknown as PeerMeta);
      });
      this.presCb(metas);
    });
    this.ch = ch;
    // Canal dédié au ping, avec accusé de réception du serveur
    this.pingCh = sb.channel(`nexus-ping:${this.code}:${this.selfId}`, { config: { broadcast: { ack: true, self: false } } });
    this.pingCh.subscribe();

    return new Promise<void>((resolve, reject) => {
      let settled = false;
      ch.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          this.everConnected = true;
          this.statusCb('connected');
          // (re)publie sa présence à chaque (re)connexion
          if (this.meta) await ch.track(this.meta);
          if (!settled) { settled = true; resolve(); }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          this.statusCb(this.everConnected ? 'reconnecting' : 'error');
          if (!settled && !this.everConnected) { settled = true; reject(new Error(`Connexion temps réel impossible (${status})`)); }
        } else if (status === 'CLOSED') {
          this.statusCb('reconnecting');
        }
      });
    });
  }

  track(meta: PeerMeta) {
    this.meta = meta;
    this.ch?.track(meta);
  }

  send(event: string, payload: unknown) {
    this.ch?.send({ type: 'broadcast', event, payload });
  }

  onMessage(cb: (e: string, p: unknown) => void) { this.msgCb = cb; }
  onPresence(cb: (m: PeerMeta[]) => void) { this.presCb = cb; }
  onStatus(cb: (s: ConnStatus) => void) { this.statusCb = cb; }

  async measurePing() {
    if (!this.pingCh) return 0;
    const t0 = performance.now();
    const res = await this.pingCh.send({ type: 'broadcast', event: 'ping', payload: {} });
    return res === 'ok' ? Math.round(performance.now() - t0) : -1;
  }

  close() {
    const sb = getSupabase();
    if (this.ch) { this.ch.untrack(); sb?.removeChannel(this.ch); }
    if (this.pingCh) sb?.removeChannel(this.pingCh);
    this.ch = this.pingCh = null;
  }
}

// ------------------------------------------------------------------ Local

/**
 * Transport local entre onglets d'un même navigateur (BroadcastChannel).
 * La présence est émulée par des battements de cœur ; idéal pour tester sans Supabase.
 */
export class LocalTransport implements Transport {
  readonly kind = 'local' as const;
  private bc: BroadcastChannel | null = null;
  private meta: PeerMeta | null = null;
  private others = new Map<string, { meta: PeerMeta; seen: number }>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private msgCb: (e: string, p: unknown) => void = () => {};
  private presCb: (m: PeerMeta[]) => void = () => {};
  private statusCb: (s: ConnStatus) => void = () => {};
  private pending = new Map<number, (ms: number) => void>();
  private pingSeq = 0;

  constructor(private code: string) {}

  private emitPresence() {
    const list = [...this.others.values()].map((o) => o.meta);
    if (this.meta) list.push(this.meta);
    this.presCb(list);
  }

  connect(meta: PeerMeta) {
    this.meta = meta;
    this.bc = new BroadcastChannel(`nexus-local-${this.code}`);
    this.bc.onmessage = (ev) => {
      const m = ev.data as { kind: string; meta?: PeerMeta; id?: string; event?: string; payload?: unknown; reply?: boolean; n?: number; to?: string };
      if (m.kind === 'hb' && m.meta) {
        const isNew = !this.others.has(m.meta.id);
        const changed = isNew || JSON.stringify(this.others.get(m.meta.id)!.meta) !== JSON.stringify(m.meta);
        this.others.set(m.meta.id, { meta: m.meta, seen: Date.now() });
        if (isNew && !m.reply) this.post({ kind: 'hb', meta: this.meta, reply: true });
        if (changed) this.emitPresence();
      } else if (m.kind === 'bye' && m.id) {
        if (this.others.delete(m.id)) this.emitPresence();
      } else if (m.kind === 'ping' && m.id && m.id !== this.meta?.id) {
        this.post({ kind: 'pong', to: m.id, n: m.n });
      } else if (m.kind === 'pong' && m.to === this.meta?.id && m.n !== undefined) {
        this.pending.get(m.n)?.(0);
      } else if (m.kind === 'msg' && m.event) {
        this.msgCb(m.event, m.payload);
      }
    };
    this.timer = setInterval(() => {
      this.post({ kind: 'hb', meta: this.meta });
      const now = Date.now();
      let removed = false;
      this.others.forEach((o, id) => { if (now - o.seen > 3500) { this.others.delete(id); removed = true; } });
      if (removed) this.emitPresence();
    }, 1000);
    this.post({ kind: 'hb', meta: this.meta });
    this.statusCb('connected');
    this.emitPresence();
    return Promise.resolve();
  }

  private post(m: unknown) {
    try { this.bc?.postMessage(m); } catch { /* canal fermé */ }
  }

  track(meta: PeerMeta) {
    this.meta = meta;
    this.post({ kind: 'hb', meta });
    this.emitPresence();
  }

  send(event: string, payload: unknown) { this.post({ kind: 'msg', event, payload }); }
  onMessage(cb: (e: string, p: unknown) => void) { this.msgCb = cb; }
  onPresence(cb: (m: PeerMeta[]) => void) { this.presCb = cb; }
  onStatus(cb: (s: ConnStatus) => void) { this.statusCb = cb; }
  /** Aller-retour vers le premier autre onglet qui répond (0 si seul). */
  measurePing() {
    if (!this.others.size || !this.meta) return Promise.resolve(0);
    const n = ++this.pingSeq;
    const t0 = performance.now();
    return new Promise<number>((resolve) => {
      const done = () => { this.pending.delete(n); resolve(Math.max(1, Math.round(performance.now() - t0))); };
      this.pending.set(n, done);
      setTimeout(() => { if (this.pending.delete(n)) resolve(-1); }, 1500);
      this.post({ kind: 'ping', id: this.meta!.id, n });
    });
  }

  close() {
    if (this.meta) this.post({ kind: 'bye', id: this.meta.id });
    if (this.timer) clearInterval(this.timer);
    this.bc?.close();
    this.bc = null;
  }
}
