/**
 * Toast, status line, and hurt-flash chrome — no combat policy.
 */
export class MatchFeedback {
  private toastMsg = '';
  private toastT = 0;
  private readonly statusEl: HTMLElement;

  constructor(statusEl: HTMLElement) {
    this.statusEl = statusEl;
  }

  setStatus(msg: string): void {
    this.statusEl.textContent = msg;
  }

  toast(msg: string): void {
    this.toastMsg = msg;
    this.toastT = 1.6;
  }

  get toastActive(): boolean {
    return this.toastT > 0;
  }

  get toastText(): string {
    return this.toastMsg;
  }

  /** Decay toast timer (call every frame). */
  update(dt: number): void {
    if (this.toastT > 0) this.toastT = Math.max(0, this.toastT - dt);
  }

  flashHurt(): void {
    let el = document.getElementById('hurt-flash');
    if (!el) {
      el = document.createElement('div');
      el.id = 'hurt-flash';
      document.getElementById('app')?.appendChild(el);
    }
    el.classList.remove('on');
    void el.offsetWidth;
    el.classList.add('on');
  }
}
