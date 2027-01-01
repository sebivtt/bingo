// Ein Netz, das wirklich abreißt (Issue #74): Der Browser geht über diesen Vermittler, und der zählt, was tatsächlich beim
// Server ankommt. Eingriffe von Playwright reichen hier nicht: Sie sehen nur ganze Anfragen, nie eine halbe.
import http from 'node:http';
import type { AddressInfo, Socket } from 'node:net';

/** Eine Anfrage, die ein Video oder Foto betrifft; `bytes`: wie viel davon den Vermittler erreicht hat. */
export type Sent = { method: string; path: string; offset: number | null; bytes: number; token: string; status: number | null };

const VIDEO = /\/storage\/v1\/(upload\/resumable|object\/evidence-videos\/)/;

/** Das Netz eines Handys; alle Angaben zu Bytes zählen nur Videos. */
export class Net {
  /** Alle Anfragen zu Videos, der Reihe nach. */
  readonly sent: Sent[] = [];
  private server = http.createServer((request, response) => this.pass(request, response));
  private sockets = new Set<Socket>();
  private down = false;
  private stuck = false;
  private cutAt = Infinity;
  private loseAnswerTo: RegExp | null = null;
  private held: (() => void)[] = [];
  private holdFrom = Infinity;
  private bytesPerSecond = Infinity;
  private declines = false;
  private broken = 0;
  private finish: 'ok' | 'fails' | 'failed' = 'ok';

  async start(): Promise<string> {
    this.server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.on('error', () => undefined);
      socket.on('close', () => this.sockets.delete(socket));
    });
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    this.goDown();
    await new Promise((resolve) => this.server.close(resolve));
  }

  /** Wie viele Bytes von Videos bisher gesendet wurden. */
  get videoBytes(): number {
    return this.sent.reduce((sum, { bytes }) => sum + bytes, 0);
  }

  /** Das Netz ist weg, auch mitten in einer Anfrage. */
  goDown(): void {
    this.down = true;
    for (const socket of this.sockets) socket.destroy();
  }

  /** Das Netz ist zurück. */
  comeBack(): void {
    this.down = false;
    this.stuck = false;
    this.cutAt = Infinity;
    this.loseAnswerTo = null;
  }

  /** Reißt ab, sobald insgesamt so viele Bytes von Videos gesendet sind. */
  cutAfter(bytes: number): void {
    this.cutAt = bytes;
  }

  /** Der Server bekommt die nächste passende Anfrage ganz, aber die Antwort geht verloren, und das Netz ist weg. */
  loseAnswer(method: RegExp): void {
    this.loseAnswerTo = method;
  }

  /** Kleine Anfragen kommen an, von Videos kein Byte mehr; die Verbindung bleibt dabei offen. */
  getStuck(): void {
    this.stuck = true;
  }

  /** Ab jetzt kommen Videos nur so schnell voran. */
  slowDown(bytesPerSecond: number): void {
    this.bytesPerSecond = bytesPerSecond;
  }

  /** Der Speicher kennt das fortsetzbare Hochladen nicht (mehr). */
  declineResumable(): void {
    this.declines = true;
  }

  /** Die nächsten Stücke beantwortet der Speicher mit einer Störung. */
  breakPieces(count: number): void {
    this.broken = count;
  }

  /** Beim nächsten Stück hat der Speicher alle Bytes, kann die Datei aber nicht eintragen; danach meldet er „alles da“. */
  failFinish(): void {
    this.finish = 'fails';
  }

  /** Hält jede Anfrage mit Videodaten ab dieser Stelle auf, bis `release`. */
  holdFromOffset(offset: number): void {
    this.holdFrom = offset;
  }

  get holding(): boolean {
    return this.held.length > 0;
  }

  release(): void {
    this.holdFrom = Infinity;
    for (const go of this.held.splice(0)) go();
  }

  private pass(request: http.IncomingMessage, response: http.ServerResponse): void {
    if (this.down) return void request.socket.destroy();
    const url = new URL(request.url!);
    // Alles andere geht einfach durch, auch die Vorabfragen des Browsers.
    if (!VIDEO.test(url.pathname) || request.method === 'OPTIONS') return this.forward(request, response, url, null);
    const offset = request.headers['upload-offset'];
    const entry: Sent = {
      method: request.method!,
      path: url.pathname,
      offset: offset === undefined ? null : Number(offset),
      bytes: 0,
      token: request.headers.authorization ?? '',
      status: null,
    };
    this.sent.push(entry);
    if (this.finish === 'failed' && entry.method === 'HEAD') {
      this.finish = 'ok';
      response.writeHead(200, { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'Upload-Offset', 'upload-offset': '999999999' });
      return void response.end();
    }
    const refusal = this.refusalTo(entry);
    if (refusal) return this.refuse(request, response, entry, refusal);
    const forward = () => this.forward(request, response, url, entry);
    if (entry.offset !== null && entry.offset >= this.holdFrom) this.held.push(forward);
    else forward();
  }

  /** Womit der Speicher diese Anfrage nach den Vorgaben des Tests ablehnt; `null`: gar nicht. */
  private refusalTo({ method, path }: Sent): number | null {
    if (method === 'PATCH' && this.broken > 0) {
      this.broken -= 1;
      return 500;
    }
    if (method === 'PATCH' && this.finish === 'fails') {
      this.finish = 'failed';
      return 500;
    }
    return this.declines && path.includes('/upload/resumable') ? 404 : null;
  }

  private refuse(request: http.IncomingMessage, response: http.ServerResponse, entry: Sent, status: number): void {
    entry.status = status;
    response.writeHead(status, { 'access-control-allow-origin': '*' });
    request.resume().on('end', () => response.end());
  }

  private forward(request: http.IncomingMessage, response: http.ServerResponse, url: URL, entry: Sent | null): void {
    const onward = http.request(url, { method: request.method, headers: request.headers, agent: false }, (answer) => {
      if (entry) entry.status = answer.statusCode!;
      if (entry && this.loseAnswerTo?.test(entry.method)) return this.goDown();
      response.writeHead(answer.statusCode!, answer.headers);
      answer.pipe(response);
    });
    onward.on('error', () => request.socket.destroy());
    request.socket.on('close', () => onward.destroy());
    request.on('end', () => onward.end());
    request.on('data', (chunk: Buffer) => {
      if (entry && this.stuck) return void request.pause();
      const room = entry ? this.cutAt - this.videoBytes : Infinity;
      if (entry) entry.bytes += Math.min(chunk.length, room);
      onward.write(chunk.subarray(0, Math.min(chunk.length, room)));
      if (chunk.length >= room) return this.goDown();
      if (!entry || this.bytesPerSecond === Infinity) return;
      request.pause();
      setTimeout(() => request.resume(), (chunk.length / this.bytesPerSecond) * 1000);
    });
  }
}
