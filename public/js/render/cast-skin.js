import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MEADOW_CAST } from '../../../shared/content/cast.js';
import { assetUrl, fetchAsset } from '../net/asset-base.js';
import { castMotion } from './cast-motion.js';
import { addShaderPatch } from './models.js';
import { gradeUniforms } from './renderer.js';

function styleCast(scene) {
  const variants = new Map();
  function painted(source) {
    if (variants.has(source)) return variants.get(source);
    const material = source.clone();
    if (material.isMeshStandardMaterial) {
      material.roughness = Math.max(material.roughness, 0.85);
      material.metalness *= 0.25;
      addShaderPatch(material, 'cast-storybook', (shader) => {
        gradeUniforms(shader.uniforms);
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `float edge = 1.0 - clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 );
          outgoingLight *= mix( vec3( 1.0 ), vec3( 0.78, 0.63, 0.57 ), smoothstep( 0.67, 0.99, edge ) * 0.58 );
          #include <opaque_fragment>`
        );
      });
    }
    variants.set(source, material);
    return material;
  }
  scene.traverse((node) => {
    if (!node.isMesh) return;
    node.material = Array.isArray(node.material) ? node.material.map(painted) : painted(node.material);
  });
}

// The storybook cast ships in two cuts (tools/build-cast.mjs): <body>.glb, the full ~47k-triangle character, and
// <body>-lite.glb, ~9k triangles, the same at play zoom. Phones and the Low tier load the lite cut; a character
// already loaded keeps its cut until it is loaded again. Both are meshopt-compressed.
let detail = 'full';
/** The cut a tier and device kind ('phone' | 'tablet' | 'desktop') draw. Pure. */
export const castDetailFor = (tier, kind) => (kind === 'phone' || tier === 'low' ? 'lite' : 'full');
export function setCastDetail(value) { detail = value === 'lite' ? 'lite' : 'full'; }

const templates = new Map();
const sections = [
  ['upperarm_l', 'lowerarm_l'], ['lowerarm_l', 'hand_l'],
  ['upperarm_r', 'lowerarm_r'], ['lowerarm_r', 'hand_r'],
  ['thigh_l', 'calf_l'], ['calf_l', 'foot_l'],
  ['thigh_r', 'calf_r'], ['calf_r', 'foot_r'],
];

export async function loadCastSkin(body, driver) {
  if (!Object.hasOwn(MEADOW_CAST, body)) return null;
  const file = detail === 'lite' ? `${body}-lite` : body;
  if (!templates.has(file)) {
    const pending = fetchAsset(assetUrl(`/assets/cast/${file}.glb`)).then(async (response) => {
      if (!response.ok) throw new Error(`Character asset returned HTTP ${response.status}`);
      const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await response.arrayBuffer(), '');
      styleCast(gltf.scene);
      return gltf;
    }).catch((error) => { templates.delete(file); throw error; });
    templates.set(file, pending);
  }
  const object = clone((await templates.get(file)).scene);
  const root = new THREE.Group();
  root.add(object);
  const bounds = new THREE.Box3().setFromObject(object);
  const size = bounds.getSize(new THREE.Vector3());
  if (!Number.isFinite(size.y) || size.y <= 0) throw new Error('Invalid character bounds');
  const center = bounds.getCenter(new THREE.Vector3());
  const scale = 1.95 / size.y;
  object.scale.multiplyScalar(scale);
  object.position.sub(new THREE.Vector3(center.x, bounds.min.y, center.z).multiplyScalar(scale));
  const joints = new Map();
  object.traverse((node) => {
    if (node.isBone) joints.set(node.name, node);
    if (node.isMesh) node.castShadow = true;
  });

  const from = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const aim = new THREE.Quaternion();
  const rotation = new THREE.Quaternion();
  const frame = new THREE.Quaternion();
  const links = sections.map(([start, end]) => {
    const joint = joints.get(start);
    const tip = joints.get(end);
    if (!joint || !tip) throw new Error('Incomplete character animation rig');
    joint.getWorldPosition(from);
    const bindDirection = tip.getWorldPosition(new THREE.Vector3()).sub(from).normalize()
      .applyQuaternion(joint.parent.getWorldQuaternion(rotation).invert());
    return { joint, bindDirection, rest: joint.quaternion.clone() };
  });
  const meshes = [];
  driver.traverse((node) => { if (node.isSkinnedMesh) meshes.push(node); });
  const head = joints.get('head');
  const headRest = head?.quaternion.clone();
  const euler = new THREE.Euler();
  const hand = joints.get('hand_r');

  let lastStaticStance;
  let staticPoseApplied = false;
  function update({ time = 0, speed = 0, gesture, age = 0, tool, stance, still = false, extra = null } = {}) {
    if (still && staticPoseApplied && stance === lastStaticStance && !extra) {
      root.position.y = driver.position.y;
      return;
    }
    staticPoseApplied = still;
    lastStaticStance = stance;
    const pose = castMotion(time, speed, gesture, age, tool, stance, still, extra);
    root.position.y = driver.position.y + pose.lift;
    root.rotation.set(pose.lean, 0, pose.sway);
    root.getWorldQuaternion(frame);
    for (let i = 0; i < links.length; i++) {
      const { joint, bindDirection, rest } = links[i];
      direction.fromArray(pose.limbs[i]).normalize().applyQuaternion(frame)
        .applyQuaternion(joint.parent.getWorldQuaternion(rotation).invert());
      joint.quaternion.copy(aim.setFromUnitVectors(bindDirection, direction)).multiply(rest);
    }
    if (head) head.quaternion.copy(headRest).multiply(aim.setFromEuler(euler.set(pose.nod, 0, -pose.sway)));
  }

  // Pose before attaching to avoid a visible bind-pose frame during model loads.
  update();
  for (const mesh of meshes) mesh.visible = false;
  return { root, hand, update };
}
