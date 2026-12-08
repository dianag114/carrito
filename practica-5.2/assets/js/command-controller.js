export class CommandController {
  constructor({send, onState, stability}) {
    Object.assign(this, {send, onState, stability});
    this.armed = false;
    this.generation = 0;
    this.active = "stop";
  }

  start() {
    if (this.armed || this.pending) return false;
    this.armed = true;
    this.candidate = null;
    this.onState("ARMADO");
    return true;
  }

  stop(reason, force = false) {
    const wasEnabled = this.armed || this.active !== "stop";
    const shouldSend = (wasEnabled || force) && !this.stopping;
    this.armed = false;
    this.candidate = null;
    if (wasEnabled) this.generation++;
    this.active = "stop";
    this.onState("DESARMADO", reason);
    // Esperar la respuesta en curso evita que un movimiento ya enviado adelante a STOP.
    if (shouldSend) {
      this.stopNeeded = true;
      this.flushStop();
    }
  }

  async flushStop() {
    if (this.pending || !this.stopNeeded) return;
    this.stopNeeded = false;
    this.pending = true;
    this.stopping = true;
    const generation = this.generation;
    try {
      await this.send("stop", () => generation === this.generation);
    } catch (error) {
      this.onState("ERROR", error.message);
    } finally {
      this.pending = false;
      this.stopping = false;
      this.flushStop();
    }
  }

  async update(key, now, immediate = false) {
    if (!this.armed) return;
    if (key === "conflict") return this.stop("Conflicto de comandos");
    if (key !== this.candidate) {
      this.candidate = key;
      this.since = now;
    }
    if (key === this.active) return;
    if (key === "stop") return this.stop("Posición neutral");
    if (this.active !== "stop") return this.stop("Cambio de movimiento. Vuelve a neutral.");
    if (this.pending || (!immediate && now - this.since < this.stability)) return;
    this.active = key;
    this.pending = true;
    const generation = this.generation;
    this.onState("ENVIANDO");
    try {
      await this.send(key, () => generation === this.generation);
      if (generation === this.generation) this.onState("ARMADO");
    } catch (error) {
      if (generation === this.generation) {
        this.stop(error.message);
        this.onState("ERROR", error.message);
      }
    } finally {
      this.pending = false;
      this.flushStop();
    }
  }
}
