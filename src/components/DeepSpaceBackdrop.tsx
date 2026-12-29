import { useEffect, useRef, useState } from 'react';
import { createRafDriver, getProject, types, type ISheet } from '@theatre/core';
import * as THREE from 'three';

const LOOP_SECONDS = 36;
const PROJECT_ID = 'SkillCheckDeepSpace';
const SHEET_ID = 'CosmosBackdrop';

interface KfSpec {
  id: string;
  position: number;
  value: number;
  handles?: [number, number, number, number];
}

function makeTrack(debugName: string, points: KfSpec[]) {
  return {
    type: 'BasicKeyframedTrack' as const,
    __debugName: debugName,
    keyframes: points.map((p) => ({
      id: p.id,
      position: p.position,
      value: p.value,
      handles: p.handles ?? ([0.5, 1, 0.5, 0] as [number, number, number, number]),
      connectedRight: true,
      type: 'bezier' as const,
    })),
  };
}

// Pre-authored Theatre.js v0.4.0 state driving seamless 36s deep-space choreography.
// No @theatre/studio is mounted in production.
const DEEP_SPACE_THEATRE_STATE = {
  definitionVersion: '0.4.0',
  revisionHistory: ['skillcheck-cosmos-v1'],
  sheetsById: {
    [SHEET_ID]: {
      staticOverrides: {
        byObject: {},
      },
      sequence: {
        type: 'PositionalSequence' as const,
        length: LOOP_SECONDS,
        subUnitsPerUnit: 30,
        tracksByObject: {
          CameraRig: {
            trackIdByPropPath: {
              '["driftX"]': 't_cam_x',
              '["driftY"]': 't_cam_y',
              '["driftZ"]': 't_cam_z',
              '["roll"]': 't_cam_r',
            },
            trackData: {
              t_cam_x: makeTrack('camera.driftX', [
                { id: 'cx0', position: 0, value: -0.35 },
                { id: 'cx1', position: 12, value: 0.48 },
                { id: 'cx2', position: 24, value: -0.18 },
                { id: 'cx3', position: LOOP_SECONDS, value: -0.35 },
              ]),
              t_cam_y: makeTrack('camera.driftY', [
                { id: 'cy0', position: 0, value: 0.14 },
                { id: 'cy1', position: 9, value: -0.22 },
                { id: 'cy2', position: 22, value: 0.28 },
                { id: 'cy3', position: LOOP_SECONDS, value: 0.14 },
              ]),
              t_cam_z: makeTrack('camera.driftZ', [
                { id: 'cz0', position: 0, value: 18.0 },
                { id: 'cz1', position: 18, value: 16.9 },
                { id: 'cz2', position: LOOP_SECONDS, value: 18.0 },
              ]),
              t_cam_r: makeTrack('camera.roll', [
                { id: 'cr0', position: 0, value: -0.02 },
                { id: 'cr1', position: 18, value: 0.022 },
                { id: 'cr2', position: LOOP_SECONDS, value: -0.02 },
              ]),
            },
          },
          Singularity: {
            trackIdByPropPath: {
              '["diskRotation"]': 't_bh_rot',
              '["lensingPulse"]': 't_bh_lens',
              '["diskOpacity"]': 't_bh_op',
            },
            trackData: {
              t_bh_rot: makeTrack('singularity.diskRotation', [
                { id: 'br0', position: 0, value: 0, handles: [0.33, 0.33, 0.67, 0.67] },
                { id: 'br1', position: LOOP_SECONDS, value: Math.PI * 2, handles: [0.33, 0.33, 0.67, 0.67] },
              ]),
              t_bh_lens: makeTrack('singularity.lensingPulse', [
                { id: 'bl0', position: 0, value: 0.78 },
                { id: 'bl1', position: 11, value: 1.0 },
                { id: 'bl2', position: 24, value: 0.72 },
                { id: 'bl3', position: LOOP_SECONDS, value: 0.78 },
              ]),
              t_bh_op: makeTrack('singularity.diskOpacity', [
                { id: 'bo0', position: 0, value: 0.62 },
                { id: 'bo1', position: 14, value: 0.76 },
                { id: 'bo2', position: 27, value: 0.58 },
                { id: 'bo3', position: LOOP_SECONDS, value: 0.62 },
              ]),
            },
          },
          Nebula: {
            trackIdByPropPath: {
              '["opacityPulse"]': 't_neb_op',
              '["driftOffset"]': 't_neb_drift',
            },
            trackData: {
              t_neb_op: makeTrack('nebula.opacityPulse', [
                { id: 'no0', position: 0, value: 0.65 },
                { id: 'no1', position: 10, value: 0.92 },
                { id: 'no2', position: 23, value: 0.56 },
                { id: 'no3', position: LOOP_SECONDS, value: 0.65 },
              ]),
              t_neb_drift: makeTrack('nebula.driftOffset', [
                { id: 'nd0', position: 0, value: 0, handles: [0.33, 0.33, 0.67, 0.67] },
                { id: 'nd1', position: LOOP_SECONDS, value: 1.0, handles: [0.33, 0.33, 0.67, 0.67] },
              ]),
            },
          },
          Asteroids: {
            trackIdByPropPath: {
              '["clusterRotY"]': 't_ast_y',
              '["clusterRotX"]': 't_ast_x',
              '["driftPhase"]': 't_ast_p',
            },
            trackData: {
              t_ast_y: makeTrack('asteroids.clusterRotY', [
                { id: 'ay0', position: 0, value: 0, handles: [0.33, 0.33, 0.67, 0.67] },
                { id: 'ay1', position: LOOP_SECONDS, value: Math.PI * 0.4, handles: [0.33, 0.33, 0.67, 0.67] },
              ]),
              t_ast_x: makeTrack('asteroids.clusterRotX', [
                { id: 'ax0', position: 0, value: -0.06 },
                { id: 'ax1', position: 18, value: 0.08 },
                { id: 'ax2', position: LOOP_SECONDS, value: -0.06 },
              ]),
              t_ast_p: makeTrack('asteroids.driftPhase', [
                { id: 'ap0', position: 0, value: 0, handles: [0.33, 0.33, 0.67, 0.67] },
                { id: 'ap1', position: LOOP_SECONDS, value: Math.PI * 2, handles: [0.33, 0.33, 0.67, 0.67] },
              ]),
            },
          },
          Comet: {
            trackIdByPropPath: {
              '["progress"]': 't_cmt_p',
              '["opacity"]': 't_cmt_o',
            },
            trackData: {
              t_cmt_p: makeTrack('comet.progress', [
                { id: 'cp0', position: 0, value: 0, handles: [0.33, 0.33, 0.67, 0.67] },
                { id: 'cp1', position: 26, value: 1, handles: [0.33, 0.33, 0.67, 0.67] },
                { id: 'cp2', position: LOOP_SECONDS, value: 1, handles: [0.33, 0.33, 0.67, 0.67] },
              ]),
              t_cmt_o: makeTrack('comet.opacity', [
                { id: 'co0', position: 0, value: 0 },
                { id: 'co1', position: 4, value: 0.65 },
                { id: 'co2', position: 18, value: 0.52 },
                { id: 'co3', position: 25, value: 0 },
                { id: 'co4', position: LOOP_SECONDS, value: 0 },
              ]),
            },
          },
        },
      },
    },
  },
};

// Module-level reusable math helpers (zero GC inside animation loop)
const _vec3 = new THREE.Vector3();
const _nextPos = new THREE.Vector3();
const _tangent = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

// Singleton Theatre.js handles survive React StrictMode remounts
let cachedSheet: ISheet | null = null;
function getCosmosSheet(): ISheet {
  if (cachedSheet) return cachedSheet;
  const project = getProject(PROJECT_ID, { state: DEEP_SPACE_THEATRE_STATE });
  cachedSheet = project.sheet(SHEET_ID);
  return cachedSheet;
}

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createAsteroidGeometry(seed: number, radius: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const n1 = Math.sin(vx * 3.1 + seed * 1.7) * Math.cos(vy * 2.7 - seed * 0.9);
    const n2 = Math.sin(vz * 4.3 + seed * 2.3) * 0.5;
    const scale = 0.72 + (n1 + n2 + 1.5) * 0.22;
    const squashY = 0.68 + ((seed % 5) * 0.08);
    pos.setXYZ(i, vx * scale * 1.12, vy * scale * squashY, vz * scale * 0.94);
  }
  geo.computeVertexNormals();
  return geo;
}

const NEBULA_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const NEBULA_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uDrift;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform vec3 uColorC;
  uniform float uSeed;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = rot * p * 2.04 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 centered = vUv * 2.0 - 1.0;
    float radial = length(centered * vec2(0.82, 1.05));
    float mask = smoothstep(1.02, 0.14, radial);

    vec2 p = centered * 2.1 + vec2(uSeed * 3.1 + uDrift * 0.45, uSeed * 1.4 - uTime * 0.015);
    float q = fbm(p + vec2(uTime * 0.01, -uTime * 0.008));
    float r = fbm(p + 1.8 * vec2(q, q * 0.6) + vec2(uSeed, -uSeed * 0.5));

    float cloud = smoothstep(0.28, 0.86, r) * mask;
    float filament = smoothstep(0.54, 0.88, fbm(p * 1.9 - vec2(q * 2.1, r * 1.4))) * mask;

    vec3 col = mix(uColorA, uColorB, clamp(q * 1.25, 0.0, 1.0));
    col = mix(col, uColorC, filament * 0.55);

    float alpha = (cloud * 0.52 + filament * 0.34) * uOpacity;
    gl_FragColor = vec4(col, alpha);
  }
`;

const ACCRETION_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vPos;
  void main() {
    vUv = uv;
    vPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ACCRETION_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uRotation;
  uniform float uOpacity;
  uniform float uPulse;
  varying vec3 vPos;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    float r = length(vPos.xy);
    float innerR = 2.05;
    float outerR = 6.9;
    float t = clamp((r - innerR) / (outerR - innerR), 0.0, 1.0);

    float angle = atan(vPos.y, vPos.x) + uRotation;
    float swirl = noise(vec2(cos(angle + t * 5.2) * 3.0 + uTime * 0.06, sin(angle + t * 5.2) * 3.0 - t * 4.0));
    float streaks = noise(vec2(r * 4.5, angle * 3.0 + uTime * 0.14));
    float fineBand = smoothstep(0.25, 0.92, swirl * 0.65 + streaks * 0.45);

    // Inner bright photon edge fading smoothly outward
    float innerEdge = smoothstep(0.0, 0.08, t);
    float outerFade = pow(1.0 - t, 1.85);
    float photonPeak = exp(-pow((t - 0.06) / 0.075, 2.0)) * 0.95;

    // Subtle relativistic Doppler beaming (warmer/brighter on left-approaching arc)
    float doppler = 0.62 + 0.38 * cos(atan(vPos.y, vPos.x) + 2.35);

    vec3 hotCore = vec3(0.86, 0.88, 0.78);
    vec3 midDisk = vec3(0.45, 0.41, 0.36);
    vec3 outerDust = vec3(0.14, 0.19, 0.24);
    vec3 col = mix(hotCore, midDisk, smoothstep(0.0, 0.38, t));
    col = mix(col, outerDust, smoothstep(0.32, 0.95, t));

    float intensity = (innerEdge * outerFade * (0.28 + fineBand * 0.78) + photonPeak) * doppler * uPulse;
    float alpha = clamp(intensity * uOpacity, 0.0, 0.82);
    gl_FragColor = vec4(col * (0.85 + intensity * 0.45), alpha);
  }
`;

const LENSING_FRAG = /* glsl */ `
  uniform float uPulse;
  uniform float uOpacity;
  varying vec3 vPos;

  void main() {
    float r = length(vPos.xy);
    float t = clamp((r - 2.08) / 2.2, 0.0, 1.0);
    float ring = exp(-pow((t - 0.08) / 0.14, 2.0));
    float arcFade = smoothstep(-0.2, 0.9, vPos.y / max(r, 0.001)) * 0.75 + 0.25;
    vec3 col = mix(vec3(0.76, 0.78, 0.72), vec3(0.24, 0.30, 0.36), t);
    float alpha = ring * arcFade * uPulse * uOpacity * 0.36;
    gl_FragColor = vec4(col, alpha);
  }
`;

const FILAMENT_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    float ends = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
    float wave = 0.55 + 0.45 * sin(vUv.x * 16.0 - uTime * 0.22);
    float alpha = ends * wave * uOpacity;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

const COMET_FRAG = /* glsl */ `
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    float along = clamp(vUv.x, 0.0, 1.0);
    float across = abs(vUv.y - 0.5) * 2.0;

    // Bright coma at vUv.x == 1.0 tapering smoothly toward 0.0
    float tailProfile = pow(along, 2.2) * smoothstep(1.0, 0.94, along);
    float tailWidth = mix(0.22, 0.04, along);
    float tailCore = exp(-pow(across / max(tailWidth, 0.01), 2.0));

    float comaDist = length(vec2((along - 0.955) * 6.5, (vUv.y - 0.5) * 2.2));
    float coma = exp(-comaDist * comaDist * 4.5);

    vec3 tailCol = vec3(0.55, 0.64, 0.68);
    vec3 comaCol = vec3(0.88, 0.94, 0.84);
    vec3 col = mix(tailCol, comaCol, clamp(coma * 1.4, 0.0, 1.0));
    float alpha = clamp((tailProfile * tailCore * 0.42 + coma * 0.72) * uOpacity, 0.0, 0.75);
    gl_FragColor = vec4(col, alpha);
  }
`;

export function DeepSpaceBackdrop() {
  const mountRef = useRef<HTMLDivElement>(null);
  const [webglReady, setWebglReady] = useState(true);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Probe WebGL availability gracefully before constructing renderer
    let renderer: THREE.WebGLRenderer;
    const isSoftwareGl = detectSoftwareGl();
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglReady(false);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x08090b, 1);

    const width = window.innerWidth || 1280;
    const height = window.innerHeight || 720;
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x08090b);
    scene.fog = new THREE.FogExp2(0x08090b, 0.022);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 140);
    camera.position.set(0, 0.15, 18);

    // Subtle cool/warm 3-point space lighting strictly for asteroid fragments
    const hemi = new THREE.HemisphereLight(0x3a4a63, 0x0a0b0e, 0.95);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xd9d2c5, 1.35);
    keyLight.position.set(10, 6, 8);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x6b847a, 0.75);
    rimLight.position.set(-12, -5, -8);
    scene.add(rimLight);

    // --- Track disposal references ---
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    // 1. Volumetric Nebula Clouds (NO stars, NO planets)
    const nebulaUniformsList: Array<Record<string, THREE.IUniform>> = [];
    const nebulaSpecs = [
      {
        pos: [-6.5, 1.5, -24] as [number, number, number],
        size: [36, 22] as [number, number],
        rotZ: 0.18,
        seed: 1.3,
        a: 0x0d121c,
        b: 0x112023,
        c: 0x262932,
        baseOpacity: 0.56,
      },
      {
        pos: [7.5, -2.5, -28] as [number, number, number],
        size: [38, 24] as [number, number],
        rotZ: -0.24,
        seed: 4.7,
        a: 0x0a0d14,
        b: 0x191a20,
        c: 0x252b29,
        baseOpacity: 0.48,
      },
      {
        pos: [0.5, 3.2, -32] as [number, number, number],
        size: [46, 26] as [number, number],
        rotZ: 0.06,
        seed: 8.2,
        a: 0x090b10,
        b: 0x101c22,
        c: 0x1f2226,
        baseOpacity: 0.42,
      },
    ];

    for (const spec of nebulaSpecs) {
      const geo = new THREE.PlaneGeometry(spec.size[0], spec.size[1], 1, 1);
      const uniforms: Record<string, THREE.IUniform> = {
        uTime: { value: 0 },
        uOpacity: { value: spec.baseOpacity },
        uDrift: { value: 0 },
        uSeed: { value: spec.seed },
        uColorA: { value: new THREE.Color(spec.a) },
        uColorB: { value: new THREE.Color(spec.b) },
        uColorC: { value: new THREE.Color(spec.c) },
      };
      const mat = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: NEBULA_VERT,
        fragmentShader: NEBULA_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(...spec.pos);
      mesh.rotation.z = spec.rotZ;
      mesh.renderOrder = -10;
      scene.add(mesh);
      geometries.push(geo);
      materials.push(mat);
      nebulaUniformsList.push(uniforms);
    }

    // 2. Cosmic Dust Filaments
    const filamentUniformsList: Array<Record<string, THREE.IUniform>> = [];
    const filamentCurves = [
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-18, -5.5, -14),
        new THREE.Vector3(-6, -1.8, -11),
        new THREE.Vector3(5, 1.4, -15),
        new THREE.Vector3(16, 4.2, -20),
      ]),
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-16, 6.2, -18),
        new THREE.Vector3(-5, 3.0, -14),
        new THREE.Vector3(8, 0.2, -13),
        new THREE.Vector3(19, -2.5, -17),
      ]),
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-14, -7.8, -16),
        new THREE.Vector3(-1, -5.2, -12),
        new THREE.Vector3(10, -2.4, -14),
        new THREE.Vector3(20, 0.6, -21),
      ]),
    ];

    filamentCurves.forEach((curve, i) => {
      const geo = new THREE.TubeGeometry(curve, 64, 0.045 + i * 0.015, 6, false);
      const uniforms: Record<string, THREE.IUniform> = {
        uTime: { value: 0 },
        uOpacity: { value: 0.14 - i * 0.025 },
        uColor: { value: new THREE.Color(i === 1 ? 0x627370 : 0x526073) },
      };
      const mat = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: NEBULA_VERT,
        fragmentShader: FILAMENT_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(geo, mat);
      scene.add(mesh);
      geometries.push(geo);
      materials.push(mat);
      filamentUniformsList.push(uniforms);
    });

    // 3. Distant Dark Black Hole / Singularity + Accretion Disk + Lensing Halo
    const blackHoleGroup = new THREE.Group();
    blackHoleGroup.position.set(6.4, 2.0, -13.5);
    blackHoleGroup.rotation.set(0.14, -0.24, -0.18);
    scene.add(blackHoleGroup);

    // Event horizon void core (strictly dark singularity, NOT a planet)
    const horizonGeo = new THREE.SphereGeometry(2.05, 48, 32);
    const horizonMat = new THREE.MeshBasicMaterial({ color: 0x020203 });
    const horizonMesh = new THREE.Mesh(horizonGeo, horizonMat);
    horizonMesh.renderOrder = 2;
    blackHoleGroup.add(horizonMesh);
    geometries.push(horizonGeo);
    materials.push(horizonMat);

    // Accretion disk
    const diskGeo = new THREE.RingGeometry(2.06, 6.95, 112, 6);
    const diskUniforms: Record<string, THREE.IUniform> = {
      uTime: { value: 0 },
      uRotation: { value: 0 },
      uOpacity: { value: 0.65 },
      uPulse: { value: 0.85 },
    };
    const diskMat = new THREE.ShaderMaterial({
      uniforms: diskUniforms,
      vertexShader: ACCRETION_VERT,
      fragmentShader: ACCRETION_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const diskMesh = new THREE.Mesh(diskGeo, diskMat);
    diskMesh.rotation.x = Math.PI * 0.42;
    diskMesh.renderOrder = 3;
    blackHoleGroup.add(diskMesh);
    geometries.push(diskGeo);
    materials.push(diskMat);

    // Subtle secondary gravitational lensing halo
    const lensGeo = new THREE.RingGeometry(2.08, 4.35, 96, 3);
    const lensUniforms: Record<string, THREE.IUniform> = {
      uPulse: { value: 0.8 },
      uOpacity: { value: 0.55 },
    };
    const lensMat = new THREE.ShaderMaterial({
      uniforms: lensUniforms,
      vertexShader: ACCRETION_VERT,
      fragmentShader: LENSING_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const lensMesh = new THREE.Mesh(lensGeo, lensMat);
    lensMesh.renderOrder = 1;
    blackHoleGroup.add(lensMesh);
    geometries.push(lensGeo);
    materials.push(lensMat);

    // 4. Minimalist Dark Asteroid Fragments (irregular jagged basalt shards)
    const asteroidCluster = new THREE.Group();
    scene.add(asteroidCluster);
    const asteroidMeshes: Array<{
      mesh: THREE.Mesh;
      basePos: THREE.Vector3;
      rotSpeed: THREE.Vector3;
      bobAmp: number;
      phase: number;
    }> = [];

    const asteroidCoords: Array<[number, number, number, number]> = [
      [-9.8, 3.8, -6.0, 0.28],
      [-7.4, -3.6, -4.5, 0.19],
      [-11.2, -1.2, -8.5, 0.36],
      [-4.6, 5.2, -9.2, 0.16],
      [2.8, -4.9, -6.5, 0.24],
      [9.4, -3.4, -7.8, 0.31],
      [11.6, 0.6, -10.5, 0.22],
      [-2.2, -5.8, -11.0, 0.21],
      [1.4, 5.6, -12.0, 0.18],
      [12.2, 4.9, -9.5, 0.26],
      [-8.5, 1.4, -12.8, 0.27],
      [5.5, -1.5, -4.2, 0.13],
    ];

    asteroidCoords.forEach(([x, y, z, radius], idx) => {
      const geo = createAsteroidGeometry(idx * 3.7 + 1.1, radius);
      const tone = 0x15181f + (idx % 3) * 0x050506;
      const mat = new THREE.MeshStandardMaterial({
        color: tone,
        roughness: 0.84 + (idx % 4) * 0.03,
        metalness: 0.1 + (idx % 3) * 0.06,
        flatShading: true,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.rotation.set(idx * 0.6, idx * 1.1, idx * 0.3);
      asteroidCluster.add(mesh);
      geometries.push(geo);
      materials.push(mat);
      asteroidMeshes.push({
        mesh,
        basePos: new THREE.Vector3(x, y, z),
        rotSpeed: new THREE.Vector3(
          0.12 + (idx % 3) * 0.04,
          0.18 + (idx % 4) * 0.03,
          0.08 + (idx % 2) * 0.05
        ),
        bobAmp: 0.18 + (idx % 3) * 0.11,
        phase: idx * 0.72,
      });
    });

    // 5. Faint Comet Trail gliding along a curved path
    const cometCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-19, 7.6, -15),
      new THREE.Vector3(-7, 3.8, -11.5),
      new THREE.Vector3(4, -0.4, -10.5),
      new THREE.Vector3(17, -5.8, -14.5),
    ]);
    const cometGeo = new THREE.PlaneGeometry(4.6, 0.55);
    const cometUniforms: Record<string, THREE.IUniform> = {
      uOpacity: { value: 0 },
    };
    const cometMat = new THREE.ShaderMaterial({
      uniforms: cometUniforms,
      vertexShader: NEBULA_VERT,
      fragmentShader: COMET_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const cometMesh = new THREE.Mesh(cometGeo, cometMat);
    cometMesh.renderOrder = 4;
    scene.add(cometMesh);
    geometries.push(cometGeo);
    materials.push(cometMat);

    // --- Theatre.js Sheet Objects ---
    const sheet = getCosmosSheet();
    const camObj = sheet.object(
      'CameraRig',
      {
        driftX: types.number(-0.35),
        driftY: types.number(0.14),
        driftZ: types.number(18.0),
        roll: types.number(-0.02),
      },
      { reconfigure: true }
    );
    const bhObj = sheet.object(
      'Singularity',
      {
        diskRotation: types.number(0),
        lensingPulse: types.number(0.78),
        diskOpacity: types.number(0.62),
      },
      { reconfigure: true }
    );
    const nebObj = sheet.object(
      'Nebula',
      {
        opacityPulse: types.number(0.65),
        driftOffset: types.number(0),
      },
      { reconfigure: true }
    );
    const astObj = sheet.object(
      'Asteroids',
      {
        clusterRotY: types.number(0),
        clusterRotX: types.number(-0.06),
        driftPhase: types.number(0),
      },
      { reconfigure: true }
    );
    const cometObj = sheet.object(
      'Comet',
      {
        progress: types.number(0),
        opacity: types.number(0),
      },
      { reconfigure: true }
    );

    const theatreDriver = createRafDriver({ name: 'skillcheck-cosmos' });
    sheet.sequence.play({
      iterationCount: Infinity,
      range: [0, LOOP_SECONDS],
      rate: 1,
      rafDriver: theatreDriver,
    });

    // Apply Theatre.js values into scene transforms & uniforms (zero allocations)
    const applyChoreography = (elapsedSec: number) => {
      const c = camObj.value;
      camera.position.set(c.driftX, c.driftY, c.driftZ);
      camera.lookAt(1.8, 0.35, -12);
      camera.rotation.z += c.roll;

      const bh = bhObj.value;
      diskUniforms.uTime.value = elapsedSec;
      diskUniforms.uRotation.value = bh.diskRotation;
      diskUniforms.uOpacity.value = bh.diskOpacity;
      diskUniforms.uPulse.value = bh.lensingPulse;
      lensUniforms.uPulse.value = bh.lensingPulse;

      const nb = nebObj.value;
      for (let i = 0; i < nebulaUniformsList.length; i++) {
        nebulaUniformsList[i].uTime.value = elapsedSec;
        nebulaUniformsList[i].uOpacity.value = nebulaSpecs[i].baseOpacity * nb.opacityPulse;
        nebulaUniformsList[i].uDrift.value = nb.driftOffset;
      }
      for (let i = 0; i < filamentUniformsList.length; i++) {
        filamentUniformsList[i].uTime.value = elapsedSec;
      }

      const ast = astObj.value;
      asteroidCluster.rotation.y = ast.clusterRotY;
      asteroidCluster.rotation.x = ast.clusterRotX;
      for (let i = 0; i < asteroidMeshes.length; i++) {
        const entry = asteroidMeshes[i];
        entry.mesh.position.y =
          entry.basePos.y + Math.sin(ast.driftPhase + entry.phase) * entry.bobAmp;
        entry.mesh.rotation.x = entry.phase + ast.driftPhase * entry.rotSpeed.x * 2.2;
        entry.mesh.rotation.y = entry.phase + ast.driftPhase * entry.rotSpeed.y * 2.2;
      }

      const cm = cometObj.value;
      const t = Math.min(0.995, Math.max(0.005, cm.progress));
      cometCurve.getPointAt(t, _vec3);
      cometCurve.getPointAt(Math.min(0.999, t + 0.004), _nextPos);
      _tangent.subVectors(_nextPos, _vec3).normalize();
      cometMesh.position.copy(_vec3);
      // Orient plane X-axis along velocity tangent while facing camera
      const angle = Math.atan2(_tangent.y, _tangent.x);
      cometMesh.quaternion.setFromAxisAngle(_up, 0);
      cometMesh.rotation.z = angle;
      cometUniforms.uOpacity.value = cm.opacity;
    };

    // Pause flags: video recording in /workspace, tab hidden, context lost, reduced motion
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let isRecordingVideo = document.body.dataset.videoRecording === 'true';
    let isContextLost = false;
    let frameId = 0;
    let disposed = false;
    const startTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 90);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 6);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 90);
        }
      };
      frameId = window.setTimeout(poll, 6);
    }

    const renderSingleFrame = (now: number) => {
      if (disposed || isContextLost) return;
      theatreDriver.tick(now);
      applyChoreography((now - startTime) * 0.001);
      renderer.render(scene, camera);
    };

    const scheduleNext = () => {
      if (disposed || prefersReducedMotion || isRecordingVideo || document.hidden || isContextLost) {
        return;
      }
      if (isSoftwareGl) {
        afterDraw(() => {
          if (disposed || isRecordingVideo || document.hidden || isContextLost) return;
          renderSingleFrame(performance.now());
          scheduleNext();
        });
      } else {
        frameId = requestAnimationFrame((ts) => {
          if (disposed || isRecordingVideo || document.hidden || isContextLost) return;
          renderSingleFrame(ts);
          scheduleNext();
        });
      }
    };

    const handleRecordingEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<boolean>).detail;
      isRecordingVideo = Boolean(detail);
      if (isRecordingVideo) {
        cancelAnimationFrame(frameId);
        window.clearTimeout(frameId);
      } else {
        scheduleNext();
      }
    };

    const handleVisibility = () => {
      if (document.hidden) {
        cancelAnimationFrame(frameId);
        window.clearTimeout(frameId);
      } else {
        scheduleNext();
      }
    };

    const handleResize = () => {
      if (disposed) return;
      const w = window.innerWidth || 1280;
      const h = window.innerHeight || 720;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      renderSingleFrame(performance.now());
    };

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      isContextLost = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
    };

    const handleContextRestored = () => {
      isContextLost = false;
      renderSingleFrame(performance.now());
      scheduleNext();
    };

    window.addEventListener('skillcheck:recording', handleRecordingEvent);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('resize', handleResize);
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    // Draw initial frame immediately and begin choreographed loop
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    renderSingleFrame(startTime + 2200);
    scheduleNext();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      sheet.sequence.pause();
      window.removeEventListener('skillcheck:recording', handleRecordingEvent);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  if (!webglReady) {
    return (
      <div
        aria-hidden="true"
        className="fixed inset-0 z-0 pointer-events-none bg-[#08090B]"
      />
    );
  }

  return (
    <div
      ref={mountRef}
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none bg-[#08090B] overflow-hidden"
    />
  );
}
