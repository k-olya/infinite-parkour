/**
 * Sky dome: a large inverted sphere with a custom shader —
 * gradient sky, sun disc with HDR glow (feeds the bloom pass), moon,
 * and twinkling procedural stars at night.
 */
import * as THREE from 'three';

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vDir = wp.xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform float uNight;
uniform float uStars;
uniform float uSunset;
uniform float uTime;
varying vec3 vDir;

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -0.12, 1.0);

  // base gradient
  vec3 col = mix(uHorizon, uZenith, pow(max(h, 0.0), 0.55));
  // haze below the horizon
  col = mix(col, uHorizon * 0.55, smoothstep(0.0, -0.12, d.y));

  // --- sun ---
  float sunDot = dot(d, uSunDir);
  vec3 sunCol = mix(vec3(1.0, 0.95, 0.82), vec3(1.0, 0.55, 0.25), uSunset);
  float disk = smoothstep(0.9996, 0.99992, sunDot);
  col += sunCol * disk * 14.0;
  col += sunCol * (
    pow(max(sunDot, 0.0), 180.0) * 1.2 +
    pow(max(sunDot, 0.0), 24.0) * 0.35 +
    pow(max(sunDot, 0.0), 6.0) * 0.18 * (0.4 + uSunset)
  );

  // --- moon ---
  vec3 moonDir = -uSunDir;
  float moonDot = dot(d, moonDir);
  float mDisk = smoothstep(0.99975, 0.99995, moonDot);
  col += vec3(0.75, 0.82, 1.0) * mDisk * 3.0 * uNight * uStars;
  col += vec3(0.5, 0.6, 0.9) * pow(max(moonDot, 0.0), 90.0) * 0.25 * uNight * uStars;

  // --- stars ---
  if (uStars > 0.01) {
    vec3 sp = d * 260.0;
    vec3 cell = floor(sp);
    float rnd = hash13(cell);
    float star = smoothstep(0.9965, 1.0, rnd);
    float tw = 0.55 + 0.45 * sin(uTime * (1.5 + rnd * 3.0) + rnd * 40.0);
    col += vec3(0.9, 0.95, 1.0) * star * tw * uNight
         * smoothstep(-0.05, 0.12, d.y) * 1.1 * uStars;
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

export class SkyDome {
  readonly mesh: THREE.Mesh;
  readonly uniforms: {
    uSunDir: { value: THREE.Vector3 };
    uZenith: { value: THREE.Color };
    uHorizon: { value: THREE.Color };
    uNight: { value: number };
    uStars: { value: number };
    uSunset: { value: number };
    uTime: { value: number };
  };

  constructor() {
    this.uniforms = {
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uZenith: { value: new THREE.Color(0x2f66c4) },
      uHorizon: { value: new THREE.Color(0xbfe3f2) },
      uNight: { value: 0 },
      uStars: { value: 1 },
      uSunset: { value: 0 },
      uTime: { value: 0 },
    };

    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });

    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(450, 32, 16), material);
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'sky';
  }

  update(cameraPosition: THREE.Vector3, time: number) {
    this.mesh.position.copy(cameraPosition);
    this.uniforms.uTime.value = time;
  }
}
