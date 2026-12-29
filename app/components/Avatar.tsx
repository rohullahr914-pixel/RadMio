'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Box3, DirectionalLight, Group, HemisphereLight, MathUtils, Mesh, PerspectiveCamera,
  Scene, Vector3, WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import type { LipFrame } from '../../lib/voice-audio';
import type { VoiceState } from './voice-session';

type Motion = { state: VoiceState; lips: () => LipFrame };
type Props = { path: string; motion: Motion; onFallback: () => void };
const mouth = ['aa', 'ee', 'ih', 'oh', 'ou'];

function faceRig(model: Group, vrm?: VRM) {
  const targets: {values: number[]; index: number; shape: number}[] = [];
  const closures: {values: number[]; index: number}[] = [];
  model.traverse(mesh => {
    if (!(mesh instanceof Mesh) || !mesh.morphTargetDictionary || !mesh.morphTargetInfluences) return;
    const values = mesh.morphTargetInfluences;
    for (const [name, index] of Object.entries(mesh.morphTargetDictionary)) {
      const match = /^AA_VI_(\d+)_/i.exec(name);
      if (match) targets.push({values, index, shape: Number(match[1])});
      else if (!vrm && /jawopen|mouthopen/i.test(name)) targets.push({values, index, shape: -1});
      else if (!vrm && /eyeblink/i.test(name)) closures.push({values, index});
    }
  });
  const expression = vrm?.expressionManager;
  const weights = new Float32Array(15);
  return (frame: LipFrame, blink: number, x: number, y: number, dt: number) => {
    for (let i = 1; i < weights.length; i++) {
      weights[i] = MathUtils.damp(weights[i], frame.shape === i ? frame.strength : 0, 31, dt);
    }
    if (expression) {
      expression.setValue('blink', blink);
      expression.setValue('lookLeft', Math.max(0, -x));
      expression.setValue('lookRight', Math.max(0, x));
      expression.setValue('lookDown', Math.max(0, y));
      expression.setValue('lookUp', Math.max(0, -y));
      expression.setValue('happy', 0.1);
      if (!targets.length) {
        const vowel = frame.shape >= 10 ? frame.shape - 10 : 0;
        mouth.forEach((name, i) => expression.setValue(name, i === vowel ? frame.strength * (frame.shape < 10 ? 0.3 : 1) : 0));
      }
    }
    vrm?.update(dt);
    // Apply the full viseme set after the VRM expression pass. Some models bind
    // the same morph indices to the five standard VRM vowel presets.
    targets.forEach(t => {
      t.values[t.index] = t.shape === -1 ? frame.strength : weights[t.shape] || 0;
    });
    closures.forEach(c => { c.values[c.index] = blink; });
  };
}

function character(model: Group, vrm?: VRM) {
  if (vrm) VRMUtils.rotateVRM0(vrm);
  const bone = vrm?.humanoid;
  const head = bone?.getNormalizedBoneNode('head');
  const chest = bone?.getNormalizedBoneNode('chest') ?? bone?.getNormalizedBoneNode('spine');
  for (const side of ['left', 'right'] as const) {
    const upper = bone?.getNormalizedBoneNode((side + 'UpperArm') as 'leftUpperArm' | 'rightUpperArm');
    const lower = bone?.getNormalizedBoneNode((side + 'LowerArm') as 'leftLowerArm' | 'rightLowerArm');
    if (upper && lower) {
      const sign = Math.sign(lower.position.x);
      upper.rotation.z = -sign * 1.34;
      upper.rotation.x = -0.05;
      lower.rotation.y = sign * 0.18;
    }
  }
  vrm?.update(0);
  model.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(model);
  const height = bounds.max.y - bounds.min.y;
  if (!Number.isFinite(height) || height <= 0) throw new Error('Invalid avatar dimensions.');
  const focus = head ? head.getWorldPosition(new Vector3()) : bounds.getCenter(new Vector3());
  // Normalized head is at neck height. Frame a head-and-shoulders portrait.
  if (head) focus.y -= height * 0.021;
  const span = head ? height * 0.345 : height * 1.1;
  const face = faceRig(model, vrm);
  let nextBlink = 2.4;
  const breathe = model.position.y;
  return {
    focus, span,
    update({state, lips}: Motion, x: number, y: number, seconds: number, dt: number) {
      if (seconds > nextBlink + 0.16) nextBlink = seconds + 2.7 + Math.random() * 2.8;
      const blink = Math.max(0, 1 - Math.abs(seconds - nextBlink - 0.08) / 0.08);
      const breath = Math.sin(seconds * 1.82);
      const speaking = state === 'speaking';
      const lookX = x * 0.15 + Math.sin(seconds * 1.2) * 0.018 + (state === 'thinking' ? 0.09 : 0);
      const lookY = y * 0.07 + (state === 'working' ? 0.15 : state === 'thinking' ? -0.08 : 0);
      if (head) {
        const nod = speaking ? 0.026 * Math.sin(seconds * 7) : 0.01 * breath;
        head.rotation.x = MathUtils.damp(head.rotation.x, lookY + nod, 6, dt);
        head.rotation.y = MathUtils.damp(head.rotation.y, lookX, 6, dt);
        head.rotation.z = MathUtils.damp(head.rotation.z, state === 'listening' ? 0.06 : 0.015 * breath, 5, dt);
      }
      if (chest) {
        chest.rotation.x = breath * 0.009;
        chest.rotation.y = 0.03 * Math.sin(seconds * 0.9);
      }
      model.position.y = breathe + breath * height * 0.0017;
      face(lips(), blink, lookX * 1.9, lookY * 2, dt);
    },
  };
}

export default function Avatar({path, motion, onFallback}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const current = useRef(motion);
  const [ready, setReady] = useState(false);
  useEffect(() => { current.current = motion; }, [motion]);

  useEffect(() => {
    const surface = canvas.current!;
    const controller = new AbortController();
    const {signal} = controller;
    const scene = new Scene();
    let renderer: WebGLRenderer | undefined;
    let resize: ResizeObserver | undefined;
    let visibility: IntersectionObserver | undefined;
    let visible = true, x = 0, y = 0;
    surface.addEventListener('webglcontextlost', onFallback, {signal});
    surface.addEventListener('pointermove', event => {
      const rect = surface.getBoundingClientRect();
      x = 2 * (event.clientX - rect.left) / rect.width - 1;
      y = 2 * (event.clientY - rect.top) / rect.height - 1;
    }, {signal});
    surface.addEventListener('pointerleave', () => { x = y = 0; }, {signal});

    async function mount() {
      if (!/^\/avatars\/[\w.-]+\.(vrm|glb)$/i.test(path)) throw new Error('Untrusted avatar path.');
      const context = surface.getContext('webgl2', {alpha: true, antialias: true});
      if (!context) throw new Error('WebGL2 unavailable.');
      renderer = new WebGLRenderer({canvas: surface, context, alpha: true, antialias: true});
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
      const asset = await fetch(path, {signal});
      if (!asset.ok) throw new Error('Avatar unavailable.');
      const loader = new GLTFLoader();
      loader.register(parser => new VRMLoaderPlugin(parser));
      const data = await loader.parseAsync(await asset.arrayBuffer(), '');
      if (signal.aborted) {
        VRMUtils.deepDispose(data.scene);
        return;
      }
      scene.add(data.scene);
      const rig = character(data.scene, data.userData.vrm);
      const camera = new PerspectiveCamera(27, 1, rig.span * 0.01, rig.span * 30);
      const key = new DirectionalLight(0xfff3e8, 2.2);
      key.position.set(-2, 4, 4);
      const rim = new DirectionalLight(0xb4baff, 2.6);
      rim.position.set(3, 2, -2);
      scene.add(new HemisphereLight(0xf6f9ff, 0xebdbfa, 1.75), key, rim);
      const fit = () => {
        const width = surface.clientWidth || 1, height = surface.clientHeight || 1;
        renderer?.setSize(width, height, false);
        camera.aspect = width / height;
        camera.position.copy(rig.focus);
        camera.position.z += rig.span / (2 * Math.tan(Math.PI * camera.fov / 360)) * Math.max(1, 0.82 / camera.aspect);
        camera.lookAt(rig.focus);
        camera.updateProjectionMatrix();
      };
      fit();
      resize = new ResizeObserver(fit);
      resize.observe(surface);
      visibility = new IntersectionObserver(entries => { visible = entries[0].isIntersecting; });
      visibility.observe(surface);
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
      const mobile = window.matchMedia('(pointer: coarse)');
      let last = 0, elapsed = 0;
      renderer.setAnimationLoop(time => {
        if (!visible || document.hidden || !renderer) return;
        const speech = current.current.state === 'speaking';
        const fps = speech ? 36 : reduced.matches ? 4 : mobile.matches ? 18 : 24;
        if (time - last < 1000 / fps - 1) return;
        const dt = Math.min((time - last) / 1000, 0.1);
        last = time;
        elapsed += reduced.matches ? 0 : dt;
        rig.update(current.current, reduced.matches ? 0 : x, reduced.matches ? 0 : y, elapsed, dt);
        renderer.render(scene, camera);
      });
      setReady(true);
    }

    mount().catch(() => { if (!signal.aborted) onFallback(); });
    return () => {
      controller.abort();
      resize?.disconnect();
      visibility?.disconnect();
      renderer?.setAnimationLoop(null);
      VRMUtils.deepDispose(scene);
      renderer?.dispose();
    };
  }, [path, onFallback]);

  return <>
    <canvas ref={canvas} className="voice-portrait" aria-label="Interactive agent portrait" role="img" />
    {!ready && <span className="voice-loading" role="status">Loading avatar…</span>}
  </>;
}
