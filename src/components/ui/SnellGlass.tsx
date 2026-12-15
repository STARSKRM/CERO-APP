import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

interface TrackedGlassEntry {
  id: string;
  el: HTMLElement;
  radius: number;
  rect: DOMRect;
}

interface SnellGlassContextValue {
  webglReady: boolean;
  register: (id: string, el: HTMLElement, radius: number) => void;
  unregister: (id: string) => void;
  notifyMove: () => void;
}

const SnellGlassContext = createContext<SnellGlassContextValue | null>(null);

const MAX_GLASS_RECTS = 12;

const VERTEX_SHADER = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 outColor;

uniform vec2 u_resolution;
uniform vec2 u_pointer;
uniform vec4 u_rects[${MAX_GLASS_RECTS}];
uniform float u_radii[${MAX_GLASS_RECTS}];
uniform int u_count;
uniform float u_bezelWidth;
uniform float u_ior;
uniform vec3 u_accentRgb;
uniform float u_isDark;

float sdSquircle(vec2 p, vec2 b, float r) {
  float cr = min(r, min(b.x, b.y));
  vec2 q = abs(p) - (b - vec2(cr));
  vec2 m = max(q, 0.0);
  float cornerDist = pow(pow(m.x, 2.35) + pow(m.y, 2.35), 1.0 / 2.35);
  return min(max(q.x, q.y), 0.0) + cornerDist - cr;
}

float domeHeight(vec2 p, vec2 b, float r) {
  float d = sdSquircle(p, b, r);
  float t = clamp(-d / u_bezelWidth, 0.0, 1.0);
  return sqrt(max(0.0, 1.0 - (1.0 - t) * (1.0 - t)));
}

void main() {
  vec2 px = vec2(v_uv.x * u_resolution.x, (1.0 - v_uv.y) * u_resolution.y);
  vec4 accum = vec4(0.0);

  for (int i = 0; i < ${MAX_GLASS_RECTS}; i++) {
    if (i >= u_count) break;
    vec4 rc = u_rects[i];
    vec2 center = rc.xy + rc.zw * 0.5;
    vec2 halfSize = rc.zw * 0.5;
    vec2 local = px - center;
    float r = u_radii[i];

    float d = sdSquircle(local, halfSize, r);
    if (d > 1.5 || d < -(u_bezelWidth + 2.0)) continue;

    float edgeMask = 1.0 - smoothstep(-0.75, 1.0, d);
    float innerFade = 1.0 - smoothstep(u_bezelWidth * 0.65, u_bezelWidth, -d);
    float bezelMask = edgeMask * innerFade;
    if (bezelMask <= 0.001) continue;

    float eps = 1.15;
    float zc = domeHeight(local, halfSize, r);
    float dzdx = (domeHeight(local + vec2(eps, 0.0), halfSize, r) - zc) / eps;
    float dzdy = (domeHeight(local + vec2(0.0, eps), halfSize, r) - zc) / eps;
    vec3 N = normalize(vec3(-dzdx * 14.0, -dzdy * 14.0, 1.0));
    vec3 I = vec3(0.0, 0.0, -1.0);

    vec3 refrR = refract(I, N, 1.0 / 1.486);
    vec3 refrG = refract(I, N, 1.0 / u_ior);
    vec3 refrB = refract(I, N, 1.0 / 1.516);

    vec2 lightDir = normalize(vec2(-0.7071, -0.7071));
    float specR = pow(max(0.0, dot(normalize(refrR.xy), lightDir)), 5.0);
    float specG = pow(max(0.0, dot(normalize(refrG.xy), lightDir)), 5.0);
    float specB = pow(max(0.0, dot(normalize(refrB.xy), lightDir)), 5.0);
    vec3 dispersed = vec3(specR, specG, specB);

    float cosTheta = clamp(dot(-I, N), 0.0, 1.0);
    float f0 = 0.04;
    float schlick = f0 + (1.0 - f0) * pow(1.0 - cosTheta, 5.0);
    float topLeftRim = smoothstep(-0.2, 0.9, dot(normalize(local + vec2(0.0001)), lightDir));

    float ptrDist = length(px - u_pointer);
    float caustic = exp(-ptrDist * 0.012) * 0.48;

    vec3 glassHi = mix(vec3(1.0), u_accentRgb, 0.38 + caustic * 0.4);
    vec3 rimCol = glassHi * (schlick * (0.55 + 0.65 * topLeftRim) + caustic * 0.35) + dispersed * (0.28 + 0.22 * u_isDark);

    float rimLine = smoothstep(-1.4, -0.2, d) * (1.0 - smoothstep(-0.2, 1.1, d));
    vec3 borderCol = mix(vec3(1.0), u_accentRgb, 0.45) * rimLine * (0.45 + 0.35 * topLeftRim + caustic * 0.4);

    float alpha = clamp((bezelMask * (0.18 + schlick * 0.42 + caustic * 0.22)) + rimLine * 0.36, 0.0, 0.85);
    vec3 col = rimCol + borderCol;
    accum = vec4(max(accum.rgb, col * alpha), max(accum.a, alpha));
  }

  outColor = accum;
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s);
    return null;
  }
  return s;
}

function sampleCssColorVec3(cssVar: string): [number, number, number] {
  if (typeof document === 'undefined') return [0.7, 0.85, 0.95];
  const probeCanvas = document.createElement('canvas');
  probeCanvas.width = 1;
  probeCanvas.height = 1;
  const ctx = probeCanvas.getContext('2d');
  if (!ctx) return [0.7, 0.85, 0.95];
  const val = getComputedStyle(document.documentElement).getPropertyValue(cssVar).trim();
  ctx.fillStyle = val || 'oklch(0.762 0.156 234)';
  ctx.fillRect(0, 0, 1, 1);
  const px = ctx.getImageData(0, 0, 1, 1).data;
  return [px[0] / 255, px[1] / 255, px[2] / 255];
}

export const SnellGlassProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const entriesRef = useRef<Map<string, TrackedGlassEntry>>(new Map());
  const pointerRef = useRef<[number, number]>([-999, -999]);
  const rafRef = useRef<number>(0);
  const wakeUntilRef = useRef<number>(0);
  const resizeObsRef = useRef<ResizeObserver | null>(null);
  const glStateRef = useRef<{
    gl: WebGL2RenderingContext;
    program: WebGLProgram;
    vao: WebGLVertexArrayObject;
    locs: {
      resolution: WebGLUniformLocation | null;
      pointer: WebGLUniformLocation | null;
      rects: WebGLUniformLocation | null;
      radii: WebGLUniformLocation | null;
      count: WebGLUniformLocation | null;
      bezelWidth: WebGLUniformLocation | null;
      ior: WebGLUniformLocation | null;
      accentRgb: WebGLUniformLocation | null;
      isDark: WebGLUniformLocation | null;
    };
    accent: [number, number, number];
    isDark: number;
  } | null>(null);

  const [webglReady, setWebglReady] = useState(false);

  const refreshThemeMetrics = useCallback(() => {
    const st = glStateRef.current;
    if (!st) return;
    st.accent = sampleCssColorVec3('--accent-primary');
    const theme = document.documentElement.getAttribute('data-theme') || 'light';
    st.isDark = theme === 'light' ? 0 : 1;
  }, []);

  const drawFrame = useCallback(() => {
    rafRef.current = 0;
    const st = glStateRef.current;
    const canvas = canvasRef.current;
    if (!st || !canvas) return;

    const { gl, program, vao, locs } = st;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.0);
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const rectData = new Float32Array(MAX_GLASS_RECTS * 4);
    const radiiData = new Float32Array(MAX_GLASS_RECTS);
    let count = 0;

    entriesRef.current.forEach((entry) => {
      if (count >= MAX_GLASS_RECTS) return;
      const r = entry.el.getBoundingClientRect();
      entry.rect = r;
      if (r.width <= 1 || r.height <= 1) return;
      if (r.bottom < -30 || r.top > h + 30 || r.right < -30 || r.left > w + 30) return;
      const base = count * 4;
      rectData[base] = r.left;
      rectData[base + 1] = r.top;
      rectData[base + 2] = r.width;
      rectData[base + 3] = r.height;
      radiiData[count] = Math.min(entry.radius, Math.min(r.width, r.height) * 0.5);
      count += 1;
    });

    if (count > 0) {
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.uniform2f(locs.resolution, w, h);
      gl.uniform2f(locs.pointer, pointerRef.current[0], pointerRef.current[1]);
      gl.uniform4fv(locs.rects, rectData);
      gl.uniform1fv(locs.radii, radiiData);
      gl.uniform1i(locs.count, count);
      gl.uniform1f(locs.bezelWidth, 20.0);
      gl.uniform1f(locs.ior, 1.5);
      gl.uniform3f(locs.accentRgb, st.accent[0], st.accent[1], st.accent[2]);
      gl.uniform1f(locs.isDark, st.isDark);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    if (performance.now() < wakeUntilRef.current) {
      rafRef.current = requestAnimationFrame(drawFrame);
    }
  }, []);

  const wake = useCallback(
    (ms = 260) => {
      wakeUntilRef.current = Math.max(wakeUntilRef.current, performance.now() + ms);
      if (!rafRef.current && glStateRef.current) {
        rafRef.current = requestAnimationFrame(drawFrame);
      }
    },
    [drawFrame]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      setWebglReady(false);
      return;
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      setWebglReady(false);
      return;
    }

    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      setWebglReady(false);
      return;
    }

    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    if (!vao || !vbo) return;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    glStateRef.current = {
      gl,
      program,
      vao,
      locs: {
        resolution: gl.getUniformLocation(program, 'u_resolution'),
        pointer: gl.getUniformLocation(program, 'u_pointer'),
        rects: gl.getUniformLocation(program, 'u_rects'),
        radii: gl.getUniformLocation(program, 'u_radii'),
        count: gl.getUniformLocation(program, 'u_count'),
        bezelWidth: gl.getUniformLocation(program, 'u_bezelWidth'),
        ior: gl.getUniformLocation(program, 'u_ior'),
        accentRgb: gl.getUniformLocation(program, 'u_accentRgb'),
        isDark: gl.getUniformLocation(program, 'u_isDark'),
      },
      accent: sampleCssColorVec3('--accent-primary'),
      isDark: (document.documentElement.getAttribute('data-theme') || 'light') === 'light' ? 0 : 1,
    };
    setWebglReady(true);

    resizeObsRef.current = new ResizeObserver(() => wake(280));
    entriesRef.current.forEach((entry) => resizeObsRef.current?.observe(entry.el));

    const onPointerMove = (e: PointerEvent) => {
      pointerRef.current = [e.clientX, e.clientY];
      wake(180);
    };
    const onScroll = () => wake(240);
    const onResize = () => wake(240);

    const themeObs = new MutationObserver(() => {
      refreshThemeMetrics();
      wake(360);
    });
    themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    window.addEventListener('resize', onResize, { passive: true });

    wake(320);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('resize', onResize);
      themeObs.disconnect();
      resizeObsRef.current?.disconnect();
      gl.deleteBuffer(vbo);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      glStateRef.current = null;
    };
  }, [refreshThemeMetrics, wake]);

  const register = useCallback(
    (id: string, el: HTMLElement, radius: number) => {
      entriesRef.current.set(id, { id, el, radius, rect: el.getBoundingClientRect() });
      resizeObsRef.current?.observe(el);
      wake(340);
    },
    [wake]
  );

  const unregister = useCallback(
    (id: string) => {
      const prev = entriesRef.current.get(id);
      if (prev) resizeObsRef.current?.unobserve(prev.el);
      entriesRef.current.delete(id);
      wake(160);
    },
    [wake]
  );

  const notifyMove = useCallback(() => wake(340), [wake]);

  const ctxVal = useMemo(
    () => ({ webglReady, register, unregister, notifyMove }),
    [webglReady, register, unregister, notifyMove]
  );

  return (
    <SnellGlassContext.Provider value={ctxVal}>
      {children}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="fixed inset-0 w-screen h-screen pointer-events-none z-[35]"
      />
    </SnellGlassContext.Provider>
  );
};

export interface SnellGlassProps extends React.HTMLAttributes<HTMLDivElement> {
  radius?: number;
  children: React.ReactNode;
}

export const SnellGlass = React.forwardRef<HTMLDivElement, SnellGlassProps>(
  ({ radius = 22, className = '', style, children, ...rest }, forwardedRef) => {
    const id = useId();
    const localRef = useRef<HTMLDivElement | null>(null);
    const ctx = useContext(SnellGlassContext);

    const setRef = useCallback(
      (node: HTMLDivElement | null) => {
        localRef.current = node;
        if (typeof forwardedRef === 'function') forwardedRef(node);
        else if (forwardedRef) forwardedRef.current = node;
      },
      [forwardedRef]
    );

    useLayoutEffect(() => {
      const el = localRef.current;
      if (!el || !ctx) return;
      ctx.register(id, el, radius);
      return () => ctx.unregister(id);
    }, [ctx, id, radius]);

    return (
      <div
        ref={setRef}
        data-snell-active={ctx?.webglReady ? 'true' : 'false'}
        className={`snell-glass-shell ${className}`}
        style={{ borderRadius: `${radius}px`, ...style }}
        {...rest}
      >
        {children}
      </div>
    );
  }
);

SnellGlass.displayName = 'SnellGlass';

export function useSnellNotify() {
  return useContext(SnellGlassContext)?.notifyMove;
}
