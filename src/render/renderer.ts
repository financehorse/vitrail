import { GLASS, type Sky } from './palette';
import {
  COMPOSITE_FS, COPY_FS, DOWN_FS, FULLSCREEN_VS, FX_FS, FX_VS, GLASS_FS, GLASS_VS, ROOM_FS, UP_FS,
} from './shaders';

export const FLOATS = 12;
export const MAX_GLASS = 1400;
export const MAX_FX = 3200;
const BLOOM_LEVELS = 6;

/** A fixed-size list of instances, refilled every frame without allocating. */
export class Batch {
  readonly data: Float32Array;
  count = 0;
  constructor(readonly max: number) { this.data = new Float32Array(max * FLOATS); }
  clear(): void { this.count = 0; }
  push(
    a: number, b: number, c: number, d: number, e: number, f: number,
    g: number, h: number, i: number, j: number, k: number, l: number,
  ): void {
    if (this.count >= this.max) return;
    const o = this.count++ * FLOATS, t = this.data;
    t[o] = a; t[o + 1] = b; t[o + 2] = c; t[o + 3] = d; t[o + 4] = e; t[o + 5] = f;
    t[o + 6] = g; t[o + 7] = h; t[o + 8] = i; t[o + 9] = j; t[o + 10] = k; t[o + 11] = l;
  }
}

/** Everything one frame needs. The scene owns and mutates a single instance. */
export interface Frame {
  /** Behind-stack effects, glass, then effects on top. */
  under: Batch; glass: Batch; over: Batch;
  sky: Sky;
  time: number;
  cell: number; originX: number; originY: number;
  niches: number;
  shiftX: number; shiftY: number;
  dim: number; danger: number; flash: number;
}

interface Program { id: WebGLProgram; u: Record<string, WebGLUniformLocation> }
interface Target { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number }
interface Mesh { vao: WebGLVertexArrayObject; buf: WebGLBuffer }

interface Resources {
  room: Program; glass: Program; fx: Program; copy: Program; down: Program; up: Program; composite: Program;
  empty: WebGLVertexArrayObject; glassMesh: Mesh; fxMesh: Mesh;
  float: boolean;
  roomT: Target | null; sceneT: Target | null; bloom: Target[];
}

export class Renderer {
  private readonly gl: WebGL2RenderingContext;
  private res: Resources | null = null;
  /** Inputs of the last room drawing; NaN never compares equal, so it forces a redraw. */
  private readonly roomKey = new Float64Array(18).fill(NaN);
  private readonly roomNow = new Float64Array(18);
  private width = 0;
  private height = 0;
  onLost: () => void = () => {};
  onRestored: () => void = () => {};

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault(); // allows the browser to restore it
      this.res = null;
      this.onLost();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.build();
      this.onRestored();
    });
    this.build();
  }

  get lost(): boolean { return this.res === null; }

  resize(w: number, h: number): void {
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    if (w === this.width && h === this.height) return;
    this.width = this.canvas.width = w;
    this.height = this.canvas.height = h;
    if (this.res) this.allocate(this.res);
  }

  get size(): { w: number; h: number } { return { w: this.width, h: this.height }; }

  // ---- resources ----------------------------------------------------------

  private build(): void {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    const float = gl.getExtension('EXT_color_buffer_float') !== null || gl.getExtension('EXT_color_buffer_half_float') !== null;
    const res: Resources = {
      room: this.program(FULLSCREEN_VS, ROOM_FS), glass: this.program(GLASS_VS, GLASS_FS),
      fx: this.program(FX_VS, FX_FS), copy: this.program(FULLSCREEN_VS, COPY_FS),
      down: this.program(FULLSCREEN_VS, DOWN_FS), up: this.program(FULLSCREEN_VS, UP_FS),
      composite: this.program(FULLSCREEN_VS, COMPOSITE_FS),
      empty: gl.createVertexArray()!, glassMesh: this.mesh(MAX_GLASS), fxMesh: this.mesh(MAX_FX),
      float, roomT: null, sceneT: null, bloom: [],
    };
    gl.useProgram(res.glass.id);
    gl.uniform3fv(res.glass.u.u_glass, new Float32Array(GLASS.flat()));
    gl.useProgram(res.composite.id);
    ['u_scene', 'u_bloom', 'u_wide', 'u_room'].forEach((n, i) => gl.uniform1i(res.composite.u[n], i));
    this.res = res;
    if (this.width > 0) this.allocate(res);
  }

  private program(vs: string, fs: string): Program {
    const gl = this.gl, id = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        throw new Error(`shader: ${gl.getShaderInfoLog(s)}`);
      }
      gl.attachShader(id, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(`link: ${gl.getProgramInfoLog(id)}`);
    }
    const u: Program['u'] = {};
    const n = (gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS) as number | null) ?? 0;
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(id, i)!.name;
      u[name.replace('[0]', '')] = gl.getUniformLocation(id, name)!;
    }
    return { id, u };
  }

  private mesh(max: number): Mesh {
    const gl = this.gl, vao = gl.createVertexArray()!, buf = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, max * FLOATS * 4, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FLOATS * 4, i * 16);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);
    return { vao, buf };
  }

  private target(w: number, h: number, float: boolean): Target {
    const gl = this.gl, tex = gl.createTexture()!, fbo = gl.createFramebuffer()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, float ? gl.RGBA16F : gl.RGBA8, w, h);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo, w, h };
  }

  private allocate(r: Resources): void {
    const gl = this.gl;
    for (const t of [r.roomT, r.sceneT, ...r.bloom]) if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); }
    r.roomT = this.target(this.width, this.height, r.float);
    r.sceneT = this.target(this.width, this.height, r.float);
    r.bloom = [];
    let w = this.width, h = this.height;
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      w = Math.max(2, w >> 1); h = Math.max(2, h >> 1);
      r.bloom.push(this.target(w, h, r.float));
    }
    this.roomKey.fill(NaN);
  }

  // ---- drawing ------------------------------------------------------------

  private bind(t: Target | null): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null);
    gl.viewport(0, 0, t ? t.w : this.width, t ? t.h : this.height);
  }

  private tex(unit: number, t: Target): void {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, t.tex);
  }

  private place(p: Program, f: Frame): void {
    const gl = this.gl;
    gl.useProgram(p.id);
    gl.uniform2f(p.u.u_res, this.width, this.height);
    gl.uniform2f(p.u.u_origin, f.originX, f.originY);
    gl.uniform1f(p.u.u_cell, f.cell);
  }

  private batch(b: Batch, mesh: Mesh): void {
    if (b.count === 0) return;
    const gl = this.gl;
    gl.bindVertexArray(mesh.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
    gl.bufferData(gl.ARRAY_BUFFER, b.max * FLOATS * 4, gl.DYNAMIC_DRAW); // orphan, so the GPU never waits
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, b.data, 0, b.count * FLOATS);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b.count);
  }

  private drawRoom(r: Resources, f: Frame): void {
    const s = f.sky, gl = this.gl;
    // The wall is expensive and nearly always still, so it is only redrawn when it changes.
    const now = this.roomNow, old = this.roomKey;
    now[0] = f.originX; now[1] = f.originY; now[2] = f.cell; now[3] = f.niches;
    for (let i = 0; i < 3; i++) { now[4 + i] = s.top[i]; now[7 + i] = s.low[i]; now[10 + i] = s.sun[i]; now[13 + i] = s.light[i]; }
    now[16] = s.sunY; now[17] = s.strength;
    let same = true;
    for (let i = 0; i < now.length; i++) if (now[i] !== old[i]) { same = false; old[i] = now[i]; }
    if (same) return;
    this.bind(r.roomT);
    this.place(r.room, f);
    const u = r.room.u;
    gl.uniform1f(u.u_niches, f.niches);
    gl.uniform3fv(u.u_top, s.top); gl.uniform3fv(u.u_low, s.low); gl.uniform3fv(u.u_sun, s.sun);
    gl.uniform3fv(u.u_light, s.light); gl.uniform1f(u.u_sunY, s.sunY); gl.uniform1f(u.u_strength, s.strength);
    gl.bindVertexArray(r.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  draw(f: Frame): void {
    const r = this.res, gl = this.gl;
    if (!r || !r.roomT || !r.sceneT) return;
    gl.disable(gl.BLEND);
    this.drawRoom(r, f);

    this.bind(r.sceneT);
    gl.useProgram(r.copy.id);
    this.tex(0, r.roomT);
    gl.bindVertexArray(r.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // premultiplied; alpha 0 means additive
    this.place(r.fx, f);
    this.batch(f.under, r.fxMesh);
    this.place(r.glass, f);
    gl.uniform3fv(r.glass.u.u_light, f.sky.light);
    gl.uniform1f(r.glass.u.u_strength, f.sky.strength);
    gl.uniform1f(r.glass.u.u_time, f.time);
    this.batch(f.glass, r.glassMesh);
    this.place(r.fx, f);
    this.batch(f.over, r.fxMesh);
    gl.disable(gl.BLEND);

    // Bloom: shrink, then add each size back into the next one up.
    gl.bindVertexArray(r.empty);
    gl.useProgram(r.down.id);
    let src = r.sceneT;
    r.bloom.forEach((t, i) => {
      this.bind(t); this.tex(0, src);
      gl.uniform2f(r.down.u.u_texel, 1 / src.w, 1 / src.h);
      gl.uniform1f(r.down.u.u_first, i === 0 ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      src = t;
    });
    gl.useProgram(r.up.id);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = r.bloom.length - 1; i > 0; i--) {
      const from = r.bloom[i];
      this.bind(r.bloom[i - 1]); this.tex(0, from);
      gl.uniform2f(r.up.u.u_texel, 1 / from.w, 1 / from.h);
      gl.uniform1f(r.up.u.u_gain, 0.9);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);

    this.bind(null);
    this.place(r.composite, f);
    const u = r.composite.u;
    gl.uniform2f(u.u_shift, -f.shiftX / this.width, f.shiftY / this.height);
    gl.uniform1f(u.u_time, f.time % 1000); gl.uniform1f(u.u_dim, f.dim);
    gl.uniform1f(u.u_danger, f.danger); gl.uniform1f(u.u_flash, f.flash);
    this.tex(0, r.sceneT); this.tex(1, r.bloom[0]);
    this.tex(2, r.bloom[Math.min(4, r.bloom.length - 1)]); this.tex(3, r.roomT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Test hook: simulate the graphics device going away. */
  loseContext(restoreAfterMs: number): void {
    const ext = this.gl.getExtension('WEBGL_lose_context');
    ext?.loseContext();
    setTimeout(() => ext?.restoreContext(), restoreAfterMs);
  }
}
