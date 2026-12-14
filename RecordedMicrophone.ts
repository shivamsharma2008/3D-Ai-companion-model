export function microphoneError(error: unknown): string {
  const name = (error as Error)?.name;
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Microphone permission was denied. Allow it in your browser’s site settings and try again.";
  if (name === "NotFoundError")
    return "No microphone was found. Connect one and try again.";
  if (name === "NotReadableError")
    return "The microphone is busy or unavailable. Close other recording apps and retry.";
  return (error as Error)?.message || "Microphone unavailable.";
}
// Short recordings remain in RAM, go only to Groq, and are discarded on Stop.
export class RecordedMicrophone {
  private recorder?: MediaRecorder;
  private stream?: MediaStream;
  private audio?: AudioContext;
  private timer?: number;
  private deadline?: number;
  private generation = 0;
  private lastVoice?:number;
  private speechEnd?:(time:number)=>void;
  async start(handsFree: boolean, onAudio: (blob: Blob) => void, options:{silenceMs?:number;onSpeechEnd?:(time:number)=>void}={}) {
    this.stop(false);
    const silenceMs=Math.max(650,Math.min(1800,options.silenceMs||900));
    this.lastVoice=undefined;this.speechEnd=options.onSpeechEnd;
    const id = this.generation;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
      throw new Error(
        "Microphone recording requires HTTPS or localhost and a supported browser.",
      );
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: false,
    });
    if (id !== this.generation) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    this.stream = stream;
    const mime = [
      "audio/webm;codecs=opus",
      "audio/mp4",
      "audio/ogg;codecs=opus",
    ].find((t) => MediaRecorder.isTypeSupported(t));
    if (!mime) {
      this.stop(false);
      throw new Error("This browser cannot record a supported audio format.");
    }
    const recorder = new MediaRecorder(stream, {
      mimeType: mime,
      audioBitsPerSecond: 32000,
    });
    this.recorder = recorder;
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    recorder.onstop = () => {
      if (id === this.generation) {
        const blob = new Blob(chunks, { type: mime });
        if (blob.size > 100 && blob.size < 1300000) onAudio(blob);
      }
    };
    recorder.start();
    this.deadline = window.setTimeout(() => this.stop(true), 30000);
    if (handsFree) {
      this.audio = new AudioContext();
      await this.audio.resume();
      if (id !== this.generation) return;
      const source = this.audio.createMediaStreamSource(stream),
        analyser = this.audio.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      let lastVoice = performance.now(),
        heard = false;
      this.timer = window.setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const v of samples) sum += v * v;
        if (Math.sqrt(sum / samples.length) > 0.015) {
          heard = true;
          lastVoice = performance.now();this.lastVoice=lastVoice;
        }
        if (heard && performance.now() - lastVoice > silenceMs) this.stop(true);
      }, 100);
    }
  }
  stop(commit = false) {
    if(commit&&this.recorder)this.speechEnd?.(this.lastVoice??performance.now());
    this.speechEnd=undefined;
    if (!commit || !this.recorder) this.generation++;
    clearInterval(this.timer);
    clearTimeout(this.deadline);
    const recorder = this.recorder;
    this.recorder = undefined;
    if (recorder?.state === "recording") recorder.stop();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = undefined;
    void this.audio?.close().catch(() => {});
    this.audio = undefined;
  }
}
