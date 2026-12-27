import {
  MP_MAX_CHAT_LEN,
  MP_MAX_NICK_LEN,
  MP_NICK_STORAGE_KEY,
  MP_WS_STORAGE_KEY,
  normalizeRoomId,
  normalizeWsUrl,
  sanitizeNick,
} from './protocol';

export interface MpPanelMember {
  id: string;
  nick: string;
  modeLabel: string;
  isSelf?: boolean;
}

export interface MpPanelCallbacks {
  onJoin: (opts: { url: string; room: string; nick: string }) => void;
  onLeave: () => void;
  onSendChat: (text: string) => boolean;
  onWave: () => void;
  onInputFocus: () => void;
  onToast: (text: string, ms?: number) => void;
}

export class MpPanel {
  readonly el: HTMLDivElement;
  private statusEl: HTMLSpanElement;
  private nickInput: HTMLInputElement;
  private roomInput: HTMLInputElement;
  private urlInput: HTMLInputElement;
  private lobbyBtn: HTMLButtonElement;
  private joinBtn: HTMLButtonElement;
  private connectedBox: HTMLDivElement;
  private memberListEl: HTMLUListElement;
  private chatInput: HTMLInputElement;
  private open = false;
  private cb: MpPanelCallbacks;

  constructor(hostRoot: HTMLElement, cb: MpPanelCallbacks) {
    this.cb = cb;

    const panel = document.createElement('div');
    panel.id = 'mpPanel';
    panel.className = 'mp-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', '校园联机房间');
    panel.style.display = 'none';

    const head = document.createElement('div');
    head.className = 'mp-head';
    const title = document.createElement('strong');
    title.className = 'mp-title';
    title.textContent = '校园联机（beta）';
    const statusEl = document.createElement('span');
    statusEl.className = 'mp-status';
    statusEl.textContent = '离线';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'mp-close';
    closeBtn.textContent = '×';
    closeBtn.setAttribute('aria-label', '关闭联机面板');
    closeBtn.onclick = () => this.hide();
    head.append(title, statusEl, closeBtn);

    const nickRow = document.createElement('div');
    nickRow.className = 'mp-row';
    const nickLbl = document.createElement('label');
    nickLbl.className = 'mp-lbl';
    nickLbl.textContent = '昵称';
    const nickInput = document.createElement('input');
    nickInput.type = 'text';
    nickInput.maxLength = MP_MAX_NICK_LEN;
    nickInput.placeholder = '留空随机：新工同学#XXXX';
    nickInput.className = 'mp-input';
    nickInput.value = this.loadPref(MP_NICK_STORAGE_KEY);
    nickLbl.appendChild(nickInput);
    nickRow.appendChild(nickLbl);

    const roomRow = document.createElement('div');
    roomRow.className = 'mp-row mp-room-row';
    const roomInput = document.createElement('input');
    roomInput.type = 'text';
    roomInput.maxLength = 12;
    roomInput.placeholder = '4-12位房号 (如 2026)';
    roomInput.className = 'mp-input';
    const urlParams = new URLSearchParams(window.location.search);
    const paramRoom = urlParams.get('room');
    if (paramRoom && normalizeRoomId(paramRoom)) roomInput.value = paramRoom;
    const joinBtn = document.createElement('button');
    joinBtn.type = 'button';
    joinBtn.className = 'mp-btn';
    joinBtn.textContent = '进入房间';
    roomRow.append(roomInput, joinBtn);

    const lobbyBtn = document.createElement('button');
    lobbyBtn.type = 'button';
    lobbyBtn.className = 'mp-btn mp-btn-primary';
    lobbyBtn.textContent = '一键加入公共大厅（lobby-1）';

    const adv = document.createElement('details');
    adv.className = 'mp-adv';
    const advSum = document.createElement('summary');
    advSum.textContent = '高级：自定义房间服务器地址';
    const urlInput = document.createElement('input');
    urlInput.type = 'url';
    urlInput.placeholder = 'wss://... 或 ws://192.168.x.x:8787';
    urlInput.className = 'mp-input';
    const envUrl = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_MP_WS_URL || '';
    const paramWs = urlParams.get('ws') || '';
    urlInput.value = paramWs || this.loadPref(MP_WS_STORAGE_KEY) || envUrl;
    const hint = document.createElement('div');
    hint.className = 'mp-hint';
    hint.textContent = '未点击加入前零网络请求；支持 Cloudflare DO (wss://) 与本地 lan-relay.mjs (ws://)。';
    adv.append(advSum, urlInput, hint);

    const connectedBox = document.createElement('div');
    connectedBox.className = 'mp-connected-box';
    connectedBox.style.display = 'none';

    const memTitle = document.createElement('div');
    memTitle.className = 'mp-subhead';
    memTitle.textContent = '房间成员（单房上限 12 人）';
    const memberListEl = document.createElement('ul');
    memberListEl.className = 'mp-members';

    const chatRow = document.createElement('div');
    chatRow.className = 'mp-row mp-chat-row';
    const chatInput = document.createElement('input');
    chatInput.type = 'text';
    chatInput.maxLength = MP_MAX_CHAT_LEN;
    chatInput.placeholder = '发气泡消息（≤40字）';
    chatInput.className = 'mp-input';
    const chatSendBtn = document.createElement('button');
    chatSendBtn.type = 'button';
    chatSendBtn.className = 'mp-btn mp-btn-primary';
    chatSendBtn.textContent = '发送';
    const waveBtn = document.createElement('button');
    waveBtn.type = 'button';
    waveBtn.className = 'mp-btn';
    waveBtn.textContent = '👋';
    waveBtn.title = '向周围挥手';
    chatRow.append(chatInput, chatSendBtn, waveBtn);

    const leaveBtn = document.createElement('button');
    leaveBtn.type = 'button';
    leaveBtn.className = 'mp-btn mp-btn-danger';
    leaveBtn.textContent = '退出联机回到单机';

    connectedBox.append(memTitle, memberListEl, chatRow, leaveBtn);
    panel.append(head, nickRow, lobbyBtn, roomRow, adv, connectedBox);
    hostRoot.appendChild(panel);

    this.el = panel;
    this.statusEl = statusEl;
    this.nickInput = nickInput;
    this.roomInput = roomInput;
    this.urlInput = urlInput;
    this.lobbyBtn = lobbyBtn;
    this.joinBtn = joinBtn;
    this.connectedBox = connectedBox;
    this.memberListEl = memberListEl;
    this.chatInput = chatInput;

    // Input guardrails: stop keydown bleed-through, NEVER block keyup (prevents stuck WASD)
    const inputs = [nickInput, roomInput, urlInput, chatInput];
    for (const inp of inputs) {
      inp.addEventListener('focus', () => this.cb.onInputFocus());
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          inp.blur();
          this.hide();
          return;
        }
        e.stopPropagation();
      });
    }

    chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.submitChat();
      }
    });
    chatSendBtn.onclick = () => this.submitChat();
    waveBtn.onclick = () => this.cb.onWave();

    lobbyBtn.onclick = () => this.triggerJoin('lobby-1');
    joinBtn.onclick = () => {
      const r = normalizeRoomId(roomInput.value);
      if (!r) {
        this.cb.onToast('房号需为 4–12 位字母/数字/下划线/短横线', 2200);
        return;
      }
      this.triggerJoin(r);
    };
    leaveBtn.onclick = () => this.cb.onLeave();
  }

  private loadPref(key: string): string {
    try {
      return localStorage.getItem(key) || '';
    } catch {
      return '';
    }
  }

  private savePref(key: string, val: string) {
    try {
      if (val) localStorage.setItem(key, val);
      else localStorage.removeItem(key);
    } catch {
      // ignore
    }
  }

  private triggerJoin(room: string) {
    const normUrl = normalizeWsUrl(this.urlInput.value);
    if (!normUrl) {
      const details = this.el.querySelector('details');
      if (details) details.open = true;
      this.urlInput.focus();
      this.cb.onToast('请先在「高级」里填写房间服务 ws:// 或 wss:// 地址', 2800);
      return;
    }
    const nick = sanitizeNick(this.nickInput.value);
    this.savePref(MP_WS_STORAGE_KEY, normUrl);
    this.savePref(MP_NICK_STORAGE_KEY, nick);
    this.cb.onJoin({ url: normUrl, room, nick });
  }

  private submitChat() {
    const text = this.chatInput.value;
    if (this.cb.onSendChat(text)) {
      this.chatInput.value = '';
    }
  }

  setStatus(state: { connected: boolean; connecting: boolean; room: string; count: number; cap: number }) {
    if (state.connected) {
      this.statusEl.textContent = `${state.room} · ${state.count}/${state.cap}`;
      this.statusEl.dataset.state = 'on';
      this.connectedBox.style.display = '';
      this.lobbyBtn.style.display = 'none';
      this.joinBtn.textContent = '切换房间';
    } else if (state.connecting) {
      this.statusEl.textContent = '连接中…';
      this.statusEl.dataset.state = 'wait';
    } else {
      this.statusEl.textContent = '离线';
      this.statusEl.dataset.state = 'off';
      this.connectedBox.style.display = 'none';
      this.lobbyBtn.style.display = '';
      this.joinBtn.textContent = '进入房间';
    }
  }

  setMembers(members: MpPanelMember[]) {
    this.memberListEl.replaceChildren();
    for (const m of members) {
      const li = document.createElement('li');
      li.className = m.isSelf ? 'mp-mem is-self' : 'mp-mem';
      const nameSpan = document.createElement('span');
      nameSpan.className = 'mp-mem-name';
      nameSpan.textContent = m.isSelf ? `${m.nick}（我）` : m.nick;
      const modeSpan = document.createElement('span');
      modeSpan.className = 'mp-mem-mode';
      modeSpan.textContent = m.modeLabel;
      li.append(nameSpan, modeSpan);
      this.memberListEl.appendChild(li);
    }
  }

  getInputs() {
    return {
      url: this.urlInput.value,
      room: this.roomInput.value,
      nick: this.nickInput.value,
    };
  }

  toggle() {
    if (this.open) this.hide();
    else this.show();
  }

  show() {
    this.open = true;
    this.el.style.display = '';
  }

  hide() {
    this.open = false;
    this.el.style.display = 'none';
  }

  isOpen(): boolean {
    return this.open;
  }

  dispose() {
    this.el.remove();
  }
}
