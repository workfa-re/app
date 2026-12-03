export class JobBridgeMedia {
  constructor(options: {
    local: HTMLVideoElement; remote: HTMLVideoElement;
    onSignal: (action: string, sdp: string) => Promise<void>;
    onState: (state: string) => void;
  });
  start(caller: boolean, kind: 'audio'|'video', iceServers: RTCIceServer[]): Promise<void>;
  receive(sdp: string | null): Promise<void>;
  mute(muted: boolean): void;
  stop(): void;
}
