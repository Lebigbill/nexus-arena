'use client';
import { getSupabase } from '@/lib/supabase/client';
import { MODES, type CustomLoadout, type WeaponId } from '@/lib/game/config';
import {
  INTERP_DELAY, STALE_AFTER,
  type ChatMsg, type MatchState, type NetEvent, type NetTeam, type PeerMeta, type RoomMessage, type RoomSettings, type ScoreRow, type TickMsg,
} from './protocol';
import { LocalTransport, SupabaseTransport, type ConnStatus, type Transport } from './transport';

export interface Snapshot { t: number; recv: number; s: number[]; h: number; sh: number; a: 0 | 1; f: number; b: number; w?: WeaponId }

export interface Peer {
  meta: PeerMeta;
  snaps: Snapshot[];
  offsetSamples: number[];
  offset: number;         // estimation (recv - t) minimale
  lastTickAt: number;
  ping: number;
  stats: [number, number, number];
}

export type RoomPhase = 'lobby' | 'playing' | 'ended';
export type SessionStatus = ConnStatus | 'full' | 'closed';

export const DEFAULT_SETTINGS: RoomSettings = {
  name: 'Arène', map: 'neo_tokyo', mode: 'deathmatch', duration: 10, maxPlayers: 8, isPrivate: false,
};

const CHAT_MAX = 60;

/**
 * Session d'une salle multijoueur. Classe hors React : l'UI s'abonne via `subscribe`
 * et le moteur de jeu lit `peers` / `match` directement à chaque frame.
 */
export class NetSession {
  readonly transport: Transport;
  me: PeerMeta;
  peers = new Map<string, Peer>();
  hostId: string;
  settings: RoomSettings;
  roomPhase: RoomPhase = 'lobby';
  match: MatchState | null = null;
  chat: ChatMsg[] = [];
  status: SessionStatus = 'connecting';
  myPing = 0;
  version = 0;
  /** Événements de jeu reçus (branché par <NetSync/>). */
  gameHandler: ((from: string, ev: NetEvent) => void) | null = null;
  /** Appelé quand un pair quitte la salle. */
  peerLeftHandler: ((id: string) => void) | null = null;
  /** Partie solo (entraînement) : pas de réseau, le chrono s'arrête en pause. */
  solo = false;
  /** Positionné par le moteur : vrai quand la partie solo est en pause. */
  frozen = false;
  /** Stats des bots (fournies par le moteur, fusionnées par l'hôte). */
  botStats: ((id: string) => [number, number, number] | null) | null = null;
  private remainingAt = 0;

  private outbox: NetEvent[] = [];
  private listeners = new Set<() => void>();
  private timers: ReturnType<typeof setInterval>[] = [];
  private syncRequested = false;
  private lastMatchSentAt = 0;
  private presentIds = new Set<string>();
  private dbSyncTimer: ReturnType<typeof setTimeout> | null = null;
  /** Au moins un autre joueur a déjà été vu (évite les faux messages de migration). */
  private peersSeen = false;

  constructor(
    readonly code: string,
    me: Omit<PeerMeta, 'joinedAt' | 'phase' | 'ready'>,
    readonly local: boolean,
    readonly lobbyId: string | null,
    initialSettings: RoomSettings,
    initialHost: string,
  ) {
    this.me = { ...me, ready: false, joinedAt: Date.now(), phase: 'lobby' };
    this.settings = initialSettings;
    this.hostId = initialHost;
    this.transport = local ? new LocalTransport(code) : new SupabaseTransport(code, me.id);
  }

  // ---------------------------------------------------------------- abonnement UI
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  getVersion = () => this.version;
  private bump() {
    this.version++;
    this.listeners.forEach((l) => l());
  }

  get isHost() { return this.hostId === this.me.id; }
  get playerCount() { return this.presentIds.size; }

  // ---------------------------------------------------------------- connexion
  async connect() {
    this.transport.onStatus((s) => { if (this.status !== 'full' && this.status !== 'closed') { this.status = s; this.bump(); } });
    this.transport.onMessage((event, payload) => this.onMessage(event, payload));
    this.transport.onPresence((metas) => this.onPresence(metas));
    if (this.isHost) this.me.settings = this.settings;
    await this.transport.connect(this.me);
    this.status = 'connected';
    this.systemChat(`Connecté à la salle ${this.code}`);
    this.timers.push(setInterval(() => this.periodic(), 2000));
    this.timers.push(setInterval(() => this.hostSecond(), 1000));
    this.bump();
  }

  leave() {
    if (this.status === 'closed') return;
    // dernier joueur à partir : la salle est supprimée
    if (this.lobbyId && this.isHost && this.presentIds.size <= 1) {
      getSupabase()?.from('lobbies').delete().eq('id', this.lobbyId).then(() => {});
    }
    this.timers.forEach(clearInterval);
    this.transport.close();
    this.status = 'closed';
    this.bump();
  }

  // ---------------------------------------------------------------- présence
  private onPresence(metas: PeerMeta[]) {
    const ids = new Set(metas.map((m) => m.id));
    ids.add(this.me.id);
    // départs
    this.peers.forEach((_, id) => {
      if (!ids.has(id)) {
        const name = this.peers.get(id)!.meta.name;
        this.peers.delete(id);
        this.systemChat(`${name} a quitté la salle`);
        if (this.match?.scores[id]) this.match.scores[id].connected = false;
        this.peerLeftHandler?.(id);
      }
    });
    // arrivées / mises à jour
    metas.forEach((m) => {
      if (m.id === this.me.id) return;
      const p = this.peers.get(m.id);
      if (p) p.meta = m;
      else {
        this.peers.set(m.id, { meta: m, snaps: [], offsetSamples: [], offset: 0, lastTickAt: 0, ping: 0, stats: [0, 0, 0] });
        if (this.presentIds.size > 0) this.systemChat(`${m.name} a rejoint la salle`);
        if (this.match?.scores[m.id]) this.match.scores[m.id].connected = true;
      }
    });
    this.presentIds = ids;
    if (this.peers.size > 0) this.peersSeen = true;

    // salle pleine : les derniers arrivés repartent
    const ordered = [this.me, ...[...this.peers.values()].map((p) => p.meta)].sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id));
    if (ordered.findIndex((m) => m.id === this.me.id) >= this.settings.maxPlayers) {
      this.status = 'full';
      this.leave();
      this.status = 'full';
      this.bump();
      return;
    }

    this.electHost(ordered);

    // réglages publiés par l'hôte
    const hostMeta = this.hostId === this.me.id ? this.me : this.peers.get(this.hostId)?.meta;
    if (hostMeta?.settings && !this.isHost) this.settings = hostMeta.settings;
    if (!this.isHost && this.me.settings) { delete this.me.settings; this.transport.track(this.me); }

    // arrivée en cours de partie → demande de synchronisation
    if (this.roomPhase === 'lobby' && hostMeta && hostMeta.phase === 'playing' && !this.isHost && !this.syncRequested) {
      this.syncRequested = true;
      this.sendRoom({ type: 'sync_req', i: this.me.id });
    }
    this.scheduleDbSync();
    this.bump();
  }

  /**
   * Hôte = joueur présent arrivé le plus tôt. Règle déterministe : tous les clients
   * aboutissent au même résultat sans négociation, et la migration est automatique.
   */
  private electHost(ordered: PeerMeta[]) {
    const prev = this.hostId;
    this.hostId = ordered[0].id;
    if (prev === this.hostId) return;
    const hadHost = !!prev && !this.presentIds.has(prev) && this.peersSeen;
    if (hadHost) {
      const name = this.hostId === this.me.id ? 'Vous êtes' : `${ordered[0].name} est`;
      this.systemChat(`${name} maintenant l'hôte`);
    }
    if (this.isHost) {
      this.me.settings = this.settings;
      this.transport.track(this.me);
      if (this.lobbyId && hadHost) getSupabase()?.rpc('claim_lobby_host', { p_lobby: this.lobbyId }).then(() => {});
    }
  }

  private updateMeta(patch: Partial<PeerMeta>) {
    this.me = { ...this.me, ...patch };
    this.transport.track(this.me);
    this.bump();
  }

  // ---------------------------------------------------------------- salon
  setReady(ready: boolean) { this.updateMeta({ ready }); }
  setLoadout(l: CustomLoadout) { this.updateMeta({ cls: l.classId, wpn: l.primary, def: l.defenseId, ld: l }); }

  updateSettings(patch: Partial<RoomSettings>) {
    if (!this.isHost) return;
    this.settings = { ...this.settings, ...patch };
    this.updateMeta({ settings: this.settings });
    this.scheduleDbSync();
  }

  sendChat(text: string) {
    const clean = text.trim().slice(0, 200);
    if (!clean) return;
    const msg: ChatMsg = { id: `${this.me.id}-${Date.now()}`, from: this.me.id, name: this.me.name, color: this.me.color, text: clean, t: Date.now() };
    this.pushChat(msg);
    this.sendRoom({ type: 'chat', msg });
  }

  private systemChat(text: string) {
    this.pushChat({ id: `sys-${Date.now()}-${Math.random()}`, from: 'system', name: 'SYSTÈME', color: '#64748b', text, t: Date.now(), system: true });
  }

  private pushChat(msg: ChatMsg) {
    this.chat = [...this.chat.slice(-(CHAT_MAX - 1)), msg];
    this.bump();
  }

  /** Mise à jour (différée) de la ligne `lobbies` par l'hôte. */
  private scheduleDbSync() {
    if (!this.lobbyId || !this.isHost) return;
    if (this.dbSyncTimer) clearTimeout(this.dbSyncTimer);
    this.dbSyncTimer = setTimeout(() => {
      const s = this.settings;
      getSupabase()?.from('lobbies').update({
        name: s.name, map: s.map, mode: s.mode, duration_min: s.duration, max_players: s.maxPlayers, is_private: s.isPrivate,
        player_count: Math.min(8, Math.max(1, this.presentIds.size)),
        status: this.roomPhase === 'lobby' ? 'waiting' : 'playing',
      }).eq('id', this.lobbyId!).then(() => {});
    }, 600);
  }

  // ---------------------------------------------------------------- match (hôte)
  startMatch(bots: Pick<PeerMeta, 'id' | 'name' | 'cls' | 'wpn'>[] = []) {
    if (!this.isHost) return;
    const players: Pick<PeerMeta, 'id' | 'name' | 'cls' | 'wpn'>[] = [this.me, ...[...this.peers.values()].map((p) => p.meta)].sort((a, b) => (a as PeerMeta).joinedAt - (b as PeerMeta).joinedAt);
    players.push(...bots);
    const teams: Record<string, NetTeam> = {};
    const isTeam = MODES[this.settings.mode].teams;
    players.forEach((p, i) => { if (isTeam) teams[p.id] = i % 2 === 0 ? 'red' : 'cyan'; });
    const scores: Record<string, ScoreRow> = {};
    players.forEach((p) => { scores[p.id] = this.newScore(p, teams[p.id] ?? null); });
    bots.forEach((b) => { scores[b.id].bot = true; });
    this.match = {
      id: crypto.randomUUID(), map: this.settings.map, mode: this.settings.mode, duration: this.settings.duration,
      remaining: this.settings.duration * 60, scores, teams, teamScore: { red: 0, cyan: 0 }, ended: false,
    };
    this.remainingAt = performance.now();
    this.sendRoom({ type: 'start', match: this.match });
    this.enterGame();
  }

  returnToLobby() {
    if (!this.isHost) return;
    this.sendRoom({ type: 'lobby' });
    this.backToLobby();
  }

  private newScore(p: Pick<PeerMeta, 'id' | 'name' | 'cls' | 'wpn'>, team: NetTeam | null): ScoreRow {
    // arrivée en cours de Dernier Survivant : spectateur
    const late = !!this.match && this.match.mode === 'last_survivor' && this.match.remaining < this.match.duration * 60 - 5;
    return { id: p.id, name: p.name, cls: p.cls, wpn: p.wpn, team, k: 0, d: 0, a: 0, dmg: 0, fired: 0, hit: 0, o: 0, connected: true, ...(late ? { out: true } : {}) };
  }

  /** Temps écoulé depuis le début du match (s), lissé entre deux mises à jour de l'hôte. */
  elapsed() {
    const m = this.match;
    if (!m) return 0;
    const since = this.frozen ? 0 : Math.min(1.5, (performance.now() - this.remainingAt) / 1000);
    return Math.max(0, m.duration * 60 - m.remaining + since);
  }

  /** Diffusion immédiate de l'état du match (événement d'objectif). */
  pushMatch() {
    if (this.isHost) this.broadcastMatch();
  }

  private enterGame() {
    this.roomPhase = 'playing';
    this.updateMeta({ phase: 'playing', ready: false });
    this.scheduleDbSync();
  }

  private backToLobby() {
    this.roomPhase = 'lobby';
    this.match = null;
    this.syncRequested = false;
    this.peers.forEach((p) => { p.snaps = []; });
    this.updateMeta({ phase: 'lobby', ready: false });
    this.scheduleDbSync();
  }

  /** Traitement d'une mort par l'hôte (source de vérité des scores). */
  hostOnDeath(victimId: string, killerId: string | null, assisters: string[]) {
    const m = this.match;
    if (!this.isHost || !m || m.ended) return;
    const v = m.scores[victimId];
    if (v) v.d++;
    if (v && m.mode === 'last_survivor') v.out = true;
    if (killerId && killerId !== victimId && m.scores[killerId]) {
      const k = m.scores[killerId];
      k.k++;
      if (m.mode === 'team_deathmatch' && k.team && k.team !== v?.team) m.teamScore[k.team]++;
    }
    assisters.forEach((id) => { if (id !== killerId && m.scores[id]) m.scores[id].a++; });
    this.checkEnd();
    this.broadcastMatch();
  }

  private checkEnd(timeUp = false) {
    const m = this.match;
    if (!m || m.ended) return;
    const def = MODES[m.mode];
    const rows = Object.values(m.scores);
    let winner: string | null | undefined;
    if (m.mode === 'last_survivor') {
      const inGame = rows.filter((r) => !r.out && r.connected);
      if (rows.length >= 2 && inGame.length <= 1) winner = inGame[0]?.id ?? null;
      else if (timeUp) {
        const best = inGame.reduce<ScoreRow | null>((a, b) => (!a || b.k > a.k ? b : a), null);
        winner = best?.id ?? null;
      }
    } else if (def.teams) {
      if (m.teamScore.red >= def.scoreLimit) winner = 'red';
      else if (m.teamScore.cyan >= def.scoreLimit) winner = 'cyan';
      else if (timeUp) winner = m.teamScore.red === m.teamScore.cyan ? null : m.teamScore.red > m.teamScore.cyan ? 'red' : 'cyan';
    } else {
      const top = rows.reduce<ScoreRow | null>((a, b) => (!a || b.k > a.k ? b : a), null);
      if (top && top.k >= def.scoreLimit) winner = top.id;
      else if (timeUp) {
        const best = rows.filter((r) => r.k === top?.k);
        winner = best.length === 1 ? best[0].id : null;
      }
    }
    if (winner === undefined) return;
    m.ended = true;
    m.winner = winner;
    m.mvp = rows.reduce<ScoreRow | null>((a, b) => (!a || mvpScore(b) > mvpScore(a) ? b : a), null)?.id ?? null;
    this.roomPhase = 'ended';
    this.sendRoom({ type: 'end', match: m });
    this.bump();
  }

  private hostSecond() {
    const m = this.match;
    if (!m || m.ended || this.roomPhase !== 'playing' || this.frozen) return;
    this.remainingAt = performance.now();
    if (this.isHost) {
      m.remaining = Math.max(0, m.remaining - 1);
      // ajoute les retardataires et fusionne les stats reçues dans les ticks
      this.peers.forEach((p, id) => {
        if (p.meta.phase !== 'playing') return;
        if (!m.scores[id]) m.scores[id] = this.newScore(p.meta, this.teamForNewcomer(id));
        m.scores[id].dmg = p.stats[0]; m.scores[id].fired = p.stats[1]; m.scores[id].hit = p.stats[2];
      });
      Object.values(m.scores).forEach((r) => {
        const st = r.bot ? this.botStats?.(r.id) : null;
        if (st) { r.dmg = st[0]; r.fired = st[1]; r.hit = st[2]; }
      });
      // Dernier Survivant : un joueur déconnecté est éliminé
      if (m.mode === 'last_survivor') this.checkEnd();
      if (m.remaining <= 0) this.checkEnd(true);
      else this.checkEnd();
      if (!m.ended) this.broadcastMatch();
    } else {
      m.remaining = Math.max(0, m.remaining - 1); // décompte local entre deux mises à jour
      this.bump();
    }
  }

  /** Stats locales de l'hôte (fusionnées dans son propre score). */
  setHostOwnStats(st: [number, number, number]) {
    const row = this.match?.scores[this.me.id];
    if (row && this.isHost) { row.dmg = st[0]; row.fired = st[1]; row.hit = st[2]; }
  }

  private teamForNewcomer(id: string): NetTeam | null {
    const m = this.match!;
    if (!MODES[m.mode].teams) return null;
    if (m.teams[id]) return m.teams[id];
    const red = Object.values(m.teams).filter((t) => t === 'red').length;
    const cyan = Object.values(m.teams).filter((t) => t === 'cyan').length;
    m.teams[id] = red <= cyan ? 'red' : 'cyan';
    return m.teams[id];
  }

  private broadcastMatch() {
    if (!this.match) return;
    this.lastMatchSentAt = Date.now();
    this.sendRoom({ type: 'match', match: this.match });
    this.bump();
  }

  // ---------------------------------------------------------------- jeu
  queue(ev: NetEvent) { this.outbox.push(ev); }

  sendTick(t: Omit<TickMsg, 'i' | 't' | 'e' | 'p'>) {
    const msg: TickMsg = { ...t, i: this.me.id, t: Date.now(), p: this.myPing };
    if (this.outbox.length) msg.e = this.outbox.splice(0, this.outbox.length);
    this.transport.send('tick', msg);
  }

  /** Échantillon interpolé d'un pair, `INTERP_DELAY` ms dans le passé (horloge de l'expéditeur). */
  sample(peer: Peer, nowMs = Date.now()) {
    const snaps = peer.snaps;
    if (!snaps.length) return null;
    const target = nowMs - peer.offset - INTERP_DELAY;
    let a = snaps[0];
    let b = snaps[snaps.length - 1];
    if (target >= b.t) {
      // extrapolation courte (150 ms max)
      const dt = Math.min(150, target - b.t) / 1000;
      const s = b.s.slice();
      s[0] += s[3] * dt; s[1] += s[4] * dt; s[2] += s[5] * dt;
      return { ...b, s };
    }
    for (let i = snaps.length - 1; i > 0; i--) {
      if (snaps[i - 1].t <= target) { a = snaps[i - 1]; b = snaps[i]; break; }
    }
    if (target <= a.t) return a;
    const k = (target - a.t) / Math.max(1, b.t - a.t);
    const s = a.s.map((v, i) => {
      if (i === 6) { // lacet : interpolation angulaire
        let d = b.s[6] - v;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        return v + d * k;
      }
      return v + (b.s[i] - v) * k;
    });
    return { ...b, s };
  }

  isStale(peer: Peer) { return Date.now() - peer.lastTickAt > STALE_AFTER; }

  // ---------------------------------------------------------------- réception
  private sendRoom(msg: RoomMessage) { this.transport.send('room', msg); }

  private onMessage(event: string, payload: unknown) {
    if (event === 'tick') return this.onTick(payload as TickMsg);
    const msg = payload as RoomMessage;
    switch (msg.type) {
      case 'chat': this.pushChat(msg.msg); break;
      case 'status': {
        const p = this.peers.get(msg.i);
        if (p) { p.ping = msg.p; this.bump(); }
        break;
      }
      case 'start':
        this.match = msg.match;
        this.remainingAt = performance.now();
        this.enterGame();
        break;
      case 'sync_req':
        if (this.isHost && this.match && !this.match.ended) {
          const p = this.peers.get(msg.i);
          if (p && !this.match.scores[msg.i]) this.match.scores[msg.i] = this.newScore(p.meta, this.teamForNewcomer(msg.i));
          else if (this.match.scores[msg.i]) this.match.scores[msg.i].connected = true;
          this.sendRoom({ type: 'sync', to: msg.i, match: this.match });
        }
        break;
      case 'sync':
        if (msg.to === this.me.id && this.roomPhase === 'lobby') {
          this.match = msg.match;
          this.remainingAt = performance.now();
          this.enterGame();
        }
        break;
      case 'match':
        if (!this.isHost && this.match) { this.match = msg.match; this.remainingAt = performance.now(); this.bump(); }
        break;
      case 'end':
        this.match = msg.match;
        this.roomPhase = 'ended';
        this.bump();
        break;
      case 'lobby':
        this.backToLobby();
        break;
    }
  }

  private onTick(tk: TickMsg) {
    let peer = this.peers.get(tk.i);
    if (!peer) return; // la présence n'est pas encore arrivée
    const recv = Date.now();
    peer.lastTickAt = recv;
    peer.ping = tk.p;
    peer.stats = tk.st;
    // estimation du décalage d'horloge : minimum glissant de (réception - émission)
    peer.offsetSamples.push(recv - tk.t);
    if (peer.offsetSamples.length > 60) peer.offsetSamples.shift();
    peer.offset = Math.min(...peer.offsetSamples);
    const last = peer.snaps[peer.snaps.length - 1];
    if (!last || tk.t > last.t) {
      peer.snaps.push({ t: tk.t, recv, s: tk.s, h: tk.h, sh: tk.sh, a: tk.a, f: tk.f, b: tk.b, w: tk.w });
      if (peer.snaps.length > 30) peer.snaps.shift();
    }
    if (tk.m && tk.i === this.hostId && !this.isHost) {
      const wasEnded = this.match?.ended;
      this.match = tk.m;
      if (tk.m.ended && !wasEnded) this.roomPhase = 'ended';
    }
    if (tk.e && this.gameHandler) for (const ev of tk.e) this.gameHandler(tk.i, ev);
    peer = undefined as unknown as Peer;
  }

  private async periodic() {
    try {
      const ping = await this.transport.measurePing();
      if (ping >= 0) this.myPing = ping;
    } catch { /* ignore */ }
    if (this.roomPhase === 'lobby') this.sendRoom({ type: 'status', i: this.me.id, p: this.myPing });
    if (this.isHost && this.match && !this.match.ended && Date.now() - this.lastMatchSentAt > 2500) this.broadcastMatch();
    this.bump();
  }
}

export function mvpScore(r: ScoreRow) {
  return r.k * 100 + r.a * 40 + r.o * 150 + r.dmg * 0.3 - r.d * 25;
}

/** Session active (utilisée par le moteur de jeu). */
export const activeSession: { current: NetSession | null } = { current: null };
