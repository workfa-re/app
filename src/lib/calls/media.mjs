// One offer and answer per one-to-one call. Each description includes its gathered ICE candidates.
export class JobBridgeMedia {
  constructor({ local, remote, onSignal, onState, onVisual = () => {} }) {
    Object.assign(this, { local, remote, onSignal, onState, onVisual });
    this.visual = 'off';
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
      if (!this.remote.srcObject) this.remote.srcObject = new MediaStream();
      if (!this.remote.srcObject.getTracks().includes(event.track)) this.remote.srcObject.addTrack(event.track);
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
    for (const track of source.getAudioTracks()) peer.addTrack(track, source);
    this.visualTrack = source.getVideoTracks()[0] || null;
    this.visual = this.visualTrack ? 'camera' : 'off';
    this.sender = peer.addTransceiver(this.visualTrack || 'video', {direction: 'sendrecv', streams: [source]}).sender;
    this.onVisual('local', this.visual);
    peer.ondatachannel = event => this.attachControls(event.channel);
    if (caller) this.attachControls(peer.createDataChannel('jobbridge-media-v1'));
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

  attachControls(channel) {
    if (channel.label !== 'jobbridge-media-v1') return;
    this.controls = channel;
    channel.onopen = () => this.announce();
    channel.onmessage = event => {
      if (!this.closed && ['off', 'camera', 'screen'].includes(event.data)) this.onVisual('remote', event.data);
    };
  }

  announce() {
    if (this.controls?.readyState === 'open') this.controls.send(this.visual);
  }

  async setVisual(mode) {
    if (!this.sender || this.closed || this.switching) return;
    if (mode !== 'off' && !this.peer.remoteDescription?.sdp.includes('m=video')) throw Error('Diese Gegenstelle unterstützt nur Audio.');
    this.switching = true;
    let next;
    try {
      if (mode === 'camera') next = await navigator.mediaDevices.getUserMedia({video: {facingMode: 'user', width: {ideal: 960}, frameRate: {max: 24}}, audio: false});
      if (mode === 'screen') {
        if (!navigator.mediaDevices.getDisplayMedia) throw Error('Dieser Browser unterstützt keine Bildschirmfreigabe.');
        next = await navigator.mediaDevices.getDisplayMedia({video: {frameRate: {max: 15}}, audio: false});
      }
      const track = next?.getVideoTracks()[0] || null;
      if (this.closed) { track?.stop(); return; }
      await this.sender.replaceTrack(track);
      if (this.closed) { track?.stop(); return; }
      if (this.visualTrack) {
        this.visualTrack.onended = null;
        this.visualTrack.stop();
        this.source.removeTrack(this.visualTrack);
      }
      this.visualTrack = track;
      this.visual = track ? mode : 'off';
      if (track) {
        this.source.addTrack(track);
        track.onended = () => { void this.setVisual('off').catch(() => {}); };
      }
      this.announce();
      this.onVisual('local', this.visual);
    } catch (error) {
      next?.getTracks().forEach(track => track.stop());
      throw error;
    } finally { this.switching = false; }
  }

  mute(muted) { this.source?.getAudioTracks().forEach(track => { track.enabled = !muted; }); }
  stop() {
    this.closed = true;
    clearTimeout(this.connectionTimer); clearTimeout(this.lossTimer); this.cancelGather?.();
    this.controls?.close();
    this.peer?.close(); this.source?.getTracks().forEach(track => track.stop());
    this.local.srcObject = null; this.remote.srcObject = null;
  }
}
