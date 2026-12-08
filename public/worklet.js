// Converte o áudio capturado em blocos PCM 16-bit mono de 100 ms (16 kHz) e manda para a página.
class Pcm16 extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Int16Array(1600);
    this.n = 0;
  }
  process(inputs) {
    const chans = inputs[0];
    if (!chans || !chans[0]) return true;
    const a = chans[0];
    const b = chans[1] || a;
    for (let i = 0; i < a.length; i++) {
      const s = Math.max(-1, Math.min(1, (a[i] + b[i]) / 2));
      this.buf[this.n++] = s < 0 ? s * 0x8000 : s * 0x7fff;
      if (this.n === this.buf.length) {
        this.port.postMessage(this.buf.slice().buffer);
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('pcm16', Pcm16);
