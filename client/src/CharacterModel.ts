import {
    Scene,
    Mesh,
    TransformNode,
    SceneLoader,
    AnimationGroup,
    Color3,
    Vector3,
    AssetContainer,
    Skeleton,
} from '@babylonjs/core';
import type { AnimState } from './animState';

const CAPSULE_HEIGHT = 1.8;
const CAPSULE_HALF_HEIGHT = CAPSULE_HEIGHT * 0.5;

// Shared character AssetContainer cache per Scene: downloads and parses
// character.glb once regardless of how many local or remote players join.
const characterContainerCache = new WeakMap<Scene, Promise<AssetContainer>>();
const customMaterialCache = new WeakMap<Scene, Map<string, any>>();
let nextCharacterInstanceId = 1;

function getSharedCharacterContainer(scene: Scene): Promise<AssetContainer> {
    let promise = characterContainerCache.get(scene);
    if (!promise) {
        promise = SceneLoader.LoadAssetContainerAsync('/assets/character/', 'character.glb', scene).catch((err) => {
            characterContainerCache.delete(scene);
            throw err;
        });
        characterContainerCache.set(scene, promise);
    }
    return promise;
}

function getTintedCharacterMaterial(
    scene: Scene,
    originalMat: any,
    hex: string,
): any {
    const cacheKey = `${originalMat.uniqueId}_${hex}`;
    let byKey = customMaterialCache.get(scene);
    if (!byKey) {
        byKey = new Map();
        customMaterialCache.set(scene, byKey);
    }
    let mat = byKey.get(cacheKey);
    if (!mat) {
        const cloned = typeof originalMat.clone === 'function'
            ? originalMat.clone(`charTint_${originalMat.name}_${hex}`)
            : null;
        if (cloned) {
            // Preserve the GLB's albedoTexture / diffuseTexture so cap, skin, hair, eyes, and hoodie stay full-color,
            // applying only a gentle 25% tint so teammates remain visually distinct without turning monochrome plastic.
            const tint = Color3.Lerp(Color3.White(), Color3.FromHexString(hex), 0.25);
            if ('albedoColor' in cloned) cloned.albedoColor = tint;
            if ('diffuseColor' in cloned) cloned.diffuseColor = tint;
            mat = cloned;
        } else {
            mat = originalMat;
        }
        byKey.set(cacheKey, mat);
    }
    return mat;
}

export class CharacterModel {
    private scene: Scene;
    private parentMesh: Mesh;
    private instanceId: number;

    public visualWrapper!: TransformNode;
    public animGroups: Map<AnimState, AnimationGroup> = new Map();
    public currentAnim: AnimationGroup | null = null;
    public animState: AnimState = 'idle';

    // Track hips as a TransformNode (NOT a Bone).
    // Bone.position is skeleton-local; TransformNode.position matches the anim keyframe space.
    private hipsNode: TransformNode | null = null;
    private hipsRestX = 0;
    private hipsRestY = 0;
    private hipsRestZ = 0;
    private hipsObserver: any = null;
    private clonedSkeletons: Skeleton[] = [];

    private savedLocoFrames: Map<AnimState, number> = new Map();
    private defaultMaterials: Map<string, any> = new Map();

    constructor(scene: Scene, parentMesh: Mesh) {
        this.scene = scene;
        this.parentMesh = parentMesh;
        this.instanceId = nextCharacterInstanceId++;
    }

    public async loadAssets(): Promise<void> {
        try {
            const container = await getSharedCharacterContainer(this.scene);
            const entries = container.instantiateModelsToScene(
                (name) => `${name}_char_${this.instanceId}`,
                false,
            );
            this.clonedSkeletons = entries.skeletons || [];

            const visualRoot = entries.rootNodes[0] as unknown as Mesh;
            if (!visualRoot) {
                throw new Error('Consolidated character.glb has no root node');
            }

            // Wrapper lets us rotate the character without disturbing the GLB root's
            // internal GLTF-to-BJS coordinate-system quaternions.
            this.visualWrapper = new TransformNode(`visualWrapper_${this.instanceId}`, this.scene);
            // IMPORTANT: Use .parent (direct) NOT .setParent() for the wrapper.
            this.visualWrapper.parent = this.parentMesh;
            this.visualWrapper.position = Vector3.Zero();
            this.visualWrapper.scaling = Vector3.One();
            this.visualWrapper.rotation = new Vector3(0, 0, 0);

            visualRoot.parent = this.visualWrapper;
            visualRoot.position = Vector3.Zero();

            // Mark all child meshes always-active so BabylonJS frustum culling
            // on the invisible capsule parent never hides visible character parts.
            const childMeshes = typeof visualRoot.getChildMeshes === 'function'
                ? visualRoot.getChildMeshes(false)
                : [];
            for (const m of childMeshes) {
                m.alwaysSelectAsActiveMesh = true;
                m.isPickable = false;
                if (m.material) {
                    this.defaultMaterials.set(m.uniqueId.toString(), m.material);
                }
            }

            this.alignFeetToCapsule(this.visualWrapper, visualRoot);

            const normalizeName = (name: string) =>
                name
                    .split(':')
                    .pop()!
                    .replace(new RegExp(`_char_${this.instanceId}$`), '')
                    .replace(/^mixamorig/i, '')
                    .replace(/[^a-zA-Z0-9]/g, '')
                    .toLowerCase();

            // Find the Hips TransformNode for root-motion locking.
            const descendants = typeof (visualRoot as any).getDescendants === 'function'
                ? (visualRoot as any).getDescendants(false)
                : [];
            for (const node of [visualRoot, ...descendants]) {
                if (node && node.name && normalizeName(node.name) === 'hips') {
                    this.hipsNode = node as TransformNode;
                    break;
                }
            }

            if (this.hipsNode) {
                // Capture rest position after the first animation frame settles.
                this.scene.onAfterAnimationsObservable.addOnce(() => {
                    if (this.hipsNode) {
                        this.hipsRestX = this.hipsNode.position.x;
                        this.hipsRestY = this.hipsNode.position.y;
                        this.hipsRestZ = this.hipsNode.position.z;
                    }
                    // Install per-frame root-motion cancellation.
                    this.hipsObserver = this.scene.onAfterAnimationsObservable.add(() => {
                        if (!this.hipsNode) return;
                        if (this.animState === 'sitDown' || this.animState === 'sit' || this.animState === 'standUp') return;

                        this.hipsNode.position.x = this.hipsRestX;
                        this.hipsNode.position.z = this.hipsRestZ;

                        const MAX_HIP_BOB = 0.3; // metres
                        const y = this.hipsNode.position.y;
                        if (y > this.hipsRestY + MAX_HIP_BOB) this.hipsNode.position.y = this.hipsRestY + MAX_HIP_BOB;
                        else if (y < this.hipsRestY - MAX_HIP_BOB) this.hipsNode.position.y = this.hipsRestY - MAX_HIP_BOB;
                    });
                });
            } else {
                console.warn('[rootMotion] Hips node not found — walk/run may drift.');
            }

            // Register all animation groups bundled inside character.glb
            const suffix = `_char_${this.instanceId}`;
            for (const ag of entries.animationGroups) {
                const rawName = ag.name.endsWith(suffix)
                    ? ag.name.slice(0, -suffix.length)
                    : ag.name;
                const state = rawName as AnimState;
                ag.name = state;
                ag.stop();
                ag.enableBlending = true;
                if (state === 'walk' || state === 'run') {
                    ag.blendingSpeed = 0.25;
                } else if (state === 'idle') {
                    ag.blendingSpeed = 0.1;
                } else {
                    ag.blendingSpeed = 0.05;
                }
                this.animGroups.set(state, ag);
            }
        } catch (e) {
            console.error('Failed to load base character:', e);
        }
        this.playAnim('idle');
    }

    /**
     * Position the visualWrapper so the character feet sit at the bottom of
     * the physics capsule.
     */
    private alignFeetToCapsule(wrapper: TransformNode, visualRoot: any) {
        const meshes = visualRoot.getChildMeshes ? visualRoot.getChildMeshes(false) : [];
        if (!meshes.length) {
            wrapper.position.y = -CAPSULE_HALF_HEIGHT;
            return;
        }

        wrapper.computeWorldMatrix(true);
        meshes.forEach((m: any) => m.computeWorldMatrix(true));

        let minY = Number.POSITIVE_INFINITY;
        for (const mesh of meshes) {
            const b = mesh.getBoundingInfo().boundingBox;
            if (b.minimumWorld.y < minY) minY = b.minimumWorld.y;
        }

        if (!Number.isFinite(minY)) {
            wrapper.position.y = -CAPSULE_HALF_HEIGHT;
            return;
        }

        const capsuleBottomWorld = this.parentMesh.position.y - CAPSULE_HALF_HEIGHT;
        wrapper.position.y = capsuleBottomWorld - minY;
    }

    public playAnim(state: AnimState) {
        const ag = this.animGroups.get(state);
        if (!ag) return;

        if (this.animState === state && this.currentAnim === ag && ag.isPlaying) return;

        if (this.currentAnim && (this.animState === 'walk' || this.animState === 'run')) {
            const frame = this.currentAnim.animatables?.[0]?.masterFrame ?? -1;
            if (frame >= 0) this.savedLocoFrames.set(this.animState, frame);
        }

        this.animState = state;
        if (this.currentAnim) this.currentAnim.stop();

        const loop = state !== 'jump' && state !== 'sitDown' && state !== 'land' && state !== 'standUp';
        ag.play(loop);

        if (state === 'walk' || state === 'run') {
            const saved = this.savedLocoFrames.get(state);
            if (saved !== undefined) ag.goToFrame(saved);
        }

        this.currentAnim = ag;

        if (!loop) {
            ag.onAnimationEndObservable.addOnce(() => {
                if (this.animState !== state) return;
                if (state === 'sitDown') this.playAnim('sit');
                else if (state === 'standUp' || state === 'land') this.playAnim('idle');
                else if (state === 'jump') this.playAnim('idle');
            });
        }
    }

    public applyAppearance(hex?: string | null) {
        if (!this.visualWrapper) return;

        const meshes = this.visualWrapper.getChildMeshes(false);
        for (const m of meshes) {
            const originalMat = this.defaultMaterials.get(m.uniqueId.toString());
            if (!originalMat) continue;
            if (!hex || hex === 'default') {
                m.material = originalMat;
                continue;
            }
            // Only apply subtle tint to the main body mesh, never flatten eyes/brows/hair or strip textures.
            const name = m.name.toLowerCase();
            if (name.includes('body')) {
                m.material = getTintedCharacterMaterial(this.scene, originalMat, hex);
            } else {
                m.material = originalMat;
            }
        }
    }

    public dispose() {
        if (this.hipsObserver) {
            this.scene.onAfterAnimationsObservable.remove(this.hipsObserver);
            this.hipsObserver = null;
        }
        for (const ag of this.animGroups.values()) {
            ag.dispose();
        }
        this.animGroups.clear();
        for (const skel of this.clonedSkeletons) {
            skel.dispose();
        }
        this.clonedSkeletons = [];
        if (this.visualWrapper) {
            this.visualWrapper.dispose();
        }
    }
}
