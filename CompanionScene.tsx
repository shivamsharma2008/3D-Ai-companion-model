import { useEffect, useRef } from "react";
import * as THREE from "three";
import { loadModel } from "../character/ModelLoader";
import { AnimationController } from "../character/AnimationController";
import { FootGrounding } from "../character/FootGrounding";
import type { CharacterState } from "../character/EmotionController";
type Props = {
  state: CharacterState;
  quality: string;
  mouth: boolean;
  reduced: boolean;
  amplitude: () => number;
  onReady: (c: AnimationController) => void;
  onError: (e: string) => void;
};
export function CompanionScene(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const current = useRef(props);
  current.current = props;
  useEffect(() => {
    const element = host.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
      });
    } catch {
      props.onError(
        "WebGL is unavailable. Enable hardware acceleration in your browser.",
      );
      return;
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0, 0);
    element.appendChild(renderer.domElement);
    renderer.domElement.setAttribute("aria-label", "Elaina, your 3D companion");
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 100);
    const light = new THREE.HemisphereLight(0xe6f4ff, 0x9cadd4, 1.15);
    scene.add(light);
    const key = new THREE.DirectionalLight(0xffffff, 1);
    key.position.set(-3, 5, 4);
    scene.add(key);
    // Radial contact shadow with transparent edges. No background image alteration.
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const ctx = c.getContext("2d")!;
    const gradient = ctx.createRadialGradient(64, 64, 3, 64, 64, 64);
    gradient.addColorStop(0, "rgba(12,22,55,0.30)");
    gradient.addColorStop(1, "rgba(12,22,55,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
    const texture = new THREE.CanvasTexture(c);
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.05, 0.6),
      new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
      }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.002;
    scene.add(shadow);
    let controller: AnimationController | undefined;
    let grounding: FootGrounding | undefined;
    let disposed = false;
    let last = 0;
    let frame = 0;
    let q = "";
    const resize = () => {
      const w = element.clientWidth,
        h = element.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.position.set(0, 1.08, w / h < 0.7 ? 5.8 : 5.2);
      camera.lookAt(0, 0.82, 0);
      camera.updateProjectionMatrix();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    loadModel(renderer)
      .then(({ gltf, wrapper }) => {
        if (disposed) {
          disposeObject(wrapper);
          return;
        }
        scene.add(wrapper);
        grounding = new FootGrounding(wrapper, gltf.scene);
        controller = new AnimationController(gltf.scene, gltf.animations);
        current.current.onReady(controller);
      })
      .catch((e) => {
        if (!disposed)
          current.current.onError(
            "The Elaina model could not load: " + e.message,
          );
      });
    const draw = (time: number) => {
      if (disposed) return;
      frame = requestAnimationFrame(draw);
      const dt = Math.min((time - last) / 1000, 0.05);
      last = time;
      if (document.hidden) return;
      const p = current.current;
      if (q !== p.quality) {
        q = p.quality;
        renderer.setPixelRatio(
          Math.min(
            devicePixelRatio,
            q === "high" ? 2 : q === "balanced" ? 1.5 : 1,
          ),
        );
      }
      if (controller) {
        controller.setState(p.state);
        controller.lips.enabled = p.mouth;
        if (!p.reduced) controller.update(dt, p.amplitude());
        else controller.lips.update(p.amplitude(), dt);
      }
      grounding?.update();
      renderer.render(scene, camera);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      controller?.dispose();
      disposeObject(scene);
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);
  return <div className="scene" ref={host} />;
}
function disposeObject(root: THREE.Object3D) {
  const textures = new Set<THREE.Texture>();
  const materials = new Set<THREE.Material>();
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      for (const m of Array.isArray(o.material) ? o.material : [o.material])
        materials.add(m);
    }
  });
  for (const m of materials) {
    for (const value of Object.values(m))
      if (value instanceof THREE.Texture) textures.add(value);
    m.dispose();
  }
  textures.forEach((t) => t.dispose());
}
