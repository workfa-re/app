// One offer and answer per one-to-one call. Each description includes its gathered ICE candidates.
export class JobBridgeMedia {
  constructor({ local, remote, onSignal, onState }) {
    Object.assign(this, { local, remote, onSignal, onState });
    this.closed = false;
    this.remoteSDP = null;
  }

  async start(caller, kind, iceServers) {
    const source = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: kind === 'video' && { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
    });
    if (this.closed) { source.getTracks().forEach(track => track.stop()); return; }
    this.source = source;
    this.local.srcObject = source;
    this.local.muted = true;
    void this.local.play().catch(() => {});
    const peer = this.peer = new RTCPeerConnection({ iceServers });
    peer.ontrack = event => {
      this.remote.srcObject = event.streams[0];
      void this.remote.play().catch(() => this.onState('playback'));
    };
    peer.onconnectionstatechange = () => {
      if (this.closed) return;
      if (peer.connectionState === 'connected') {
        clearTimeout(this.connectionTimer); clearTimeout(this.lossTimer); this.onState('connected');
      } else if (peer.connectionState === 'failed') {
        this.onState('failed');
      } else if (peer.connectionState === 'disconnected') {
        clearTimeout(this.lossTimer);
        this.lossTimer = setTimeout(() => { if (!this.closed && peer.connectionState === 'disconnected') this.onState('failed'); }, 12000);
      }
    };
    this.connectionTimer = setTimeout(() => { if (!this.closed) this.onState('failed'); }, 40000);
    source.getTracks().forEach(track => peer.addTrack(track, source));
    this.caller = caller;
    if (caller) await this.sendLocal(await peer.createOffer());
  }

  async sendLocal(description) {
    const peer = this.peer;
    if (this.closed) return;
    await peer.setLocalDescription(description);
    await new Promise(resolve => {
      const finish = () => { clearTimeout(timer); peer.removeEventListener('icegatheringstatechange',changed); this.cancelGather = null; resolve(); };
      const changed = () => { if (peer.iceGatheringState === 'complete' || this.closed) finish(); };
      const timer = setTimeout(finish, 5500);
      this.cancelGather = finish;
      peer.addEventListener('icegatheringstatechange',changed);
      changed();
    });
    if (!this.closed) await this.onSignal(peer.localDescription.type,peer.localDescription.sdp);
  }

  async receive(sdp) {
    if (!sdp || !this.peer || this.closed || this.remoteSDP) return;
    this.remoteSDP = sdp;
    try {
      await this.peer.setRemoteDescription({ type: this.caller ? 'answer' : 'offer', sdp });
      if (!this.caller && !this.closed) await this.sendLocal(await this.peer.createAnswer());
    } catch (error) {
      if (!this.closed) throw error;
    }
  }

  mute(muted) { this.source?.getAudioTracks().forEach(track => { track.enabled = !muted; }); }
  stop() {
    this.closed = true;
    clearTimeout(this.connectionTimer); clearTimeout(this.lossTimer); this.cancelGather?.();
    this.peer?.close(); this.source?.getTracks().forEach(track => track.stop());
    this.local.srcObject = null; this.remote.srcObject = null;
  }
}
