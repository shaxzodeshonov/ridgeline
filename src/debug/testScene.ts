import {
  BoxGeometry, Color, DirectionalLight, Fog, GridHelper, HemisphereLight, InstancedMesh, Mesh,
  MeshStandardMaterial, Object3D, PerspectiveCamera, PlaneGeometry, Scene,
} from 'three/webgpu';
import { config } from '../core/config.ts';
import { Rng } from '../core/rng.ts';
import type { CubeState } from './cube.ts';

const POST_COUNT = 160;
const CUBE_SIZE = 1.2;

/** Grey test ground with seeded posts, so speed and smoothness are easy to see. */
export class TestScene {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(config.camera.fov, 1, 0.1, 400);
  private readonly cube: Mesh;

  constructor(seed: number) {
    const { scene } = this;
    const sky = new Color(0xb9c4cc);
    scene.background = sky;
    scene.fog = new Fog(sky, 60, 180);

    scene.add(new HemisphereLight(0xdfe9f2, 0x5b554c, 2));
    const sun = new DirectionalLight(0xfff0dc, 2.6);
    sun.position.set(-30, 40, 20);
    scene.add(sun);

    const ground = new Mesh(
      new PlaneGeometry(500, 500).rotateX(-Math.PI / 2),
      new MeshStandardMaterial({ color: 0x77797a, roughness: 1 }),
    );
    scene.add(ground);
    const grid = new GridHelper(200, 100, 0x3f4346, 0x5f6366);
    grid.position.y = 0.01;
    scene.add(grid);

    const rng = new Rng(seed);
    const posts = new InstancedMesh(
      new BoxGeometry(0.4, 1, 0.4).translate(0, 0.5, 0),
      new MeshStandardMaterial({ color: 0x4d5358, roughness: 0.9 }),
      POST_COUNT,
    );
    const placer = new Object3D();
    for (let i = 0; i < POST_COUNT; i++) {
      // Kept away from the start, where the cube drives its circle.
      const angle = rng.range(0, Math.PI * 2);
      const radius = rng.range(32, 95);
      placer.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
      placer.scale.y = rng.range(0.8, 4);
      placer.updateMatrix();
      posts.setMatrixAt(i, placer.matrix);
    }
    posts.frustumCulled = false;
    scene.add(posts);

    this.cube = new Mesh(
      new BoxGeometry(CUBE_SIZE, CUBE_SIZE, CUBE_SIZE),
      new MeshStandardMaterial({ color: 0xe2571e, roughness: 0.6 }),
    );
    this.cube.position.y = CUBE_SIZE / 2;
    // A dark nose shows which way it faces.
    const nose = new Mesh(
      new BoxGeometry(0.5, 0.3, 0.5),
      new MeshStandardMaterial({ color: 0x22262a, roughness: 0.6 }),
    );
    nose.position.set(0, 0, -CUBE_SIZE / 2 - 0.2);
    this.cube.add(nose);
    scene.add(this.cube);
  }

  update(state: CubeState): void {
    this.cube.position.x = state.x;
    this.cube.position.z = state.z;
    this.cube.rotation.y = state.heading;

    const { fov, height, distance } = config.camera;
    if (this.camera.fov !== fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.position.set(state.x, height, state.z + distance);
    this.camera.lookAt(state.x, 0.8, state.z);
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }
}
