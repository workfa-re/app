export class JobBridgeMedia {
  constructor(options: {
    local: HTMLVideoElement; remote: HTMLVideoElement;
    onSignal: (action: string, sdp: string) => Promise<void>;
    onVisual?: (side: "local" | "remote", mode: "off" | "camera" | "screen") => void;
    onState: (state: string) => void;
  });
  start(caller: boolean, kind: 'audio'|'video', iceServers: RTCIceServer[]): Promise<void>;
  receive(sdp: string | null): Promise<void>;
  setVisual(mode: "off" | "camera" | "screen"): Promise<void>;
  mute(muted: boolean): void;
  stop(): void;
}
