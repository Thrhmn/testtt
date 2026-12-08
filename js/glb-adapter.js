// Three.js adapter for GLB / self-contained GLTF models. Same interface as XktAdapter.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export class GlbAdapter {
  constructor(host) {
    this.host = host;
    this.r = new THREE.WebGLRenderer({ antialias: true });
    this.r.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.canvas = this.r.domElement; host.appendChild(this.canvas);
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(0x0a1424);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.3));
    const d = new THREE.DirectionalLight(0xffffff, 1.6); d.position.set(1, 2, 1.5); this.scene.add(d);
    this.persp = new THREE.PerspectiveCamera(50, 1, 0.01, 1e5);
    this.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -1e4, 1e4);
    this.cam = this.persp; this.orthoH = 1;
    this.controls = new OrbitControls(this.cam, this.canvas); // 1-finger orbit, 2-finger dolly+pan
    this.controls.addEventListener('change', () => this.render());
    this.ray = new THREE.Raycaster(); this.sel = null; this.hl = [];
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host);
    this.cbs = [];
  }

  async load(url, name, onProgress) {
    const gltf = await new GLTFLoader().loadAsync(url, e => e.total && onProgress && onProgress(e.loaded / e.total));
    this.root = gltf.scene; this.scene.add(this.root);
    this.nodes = new Map(); this.meshes = []; this.tris = 0;
    this.root.traverse(o => {
      this.nodes.set(o.uuid, o);
      if (o.isMesh) { this.meshes.push(o); const g = o.geometry; this.tris += (g.index ? g.index.count : g.attributes.position.count) / 3; }
    });
    if (!this.meshes.length) throw new Error('The file contains no mesh geometry.');
    this.box = new THREE.Box3().setFromObject(this.root);
    this.fit(true); this.initial = { dir: this.cam.position.clone().sub(this.controls.target).normalize(), dist: this.cam.position.distanceTo(this.controls.target) };
    this.resize();
  }

  render() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = 0; this._proj(); this.r.render(this.scene, this.cam); this.cbs.forEach(f => f());
    });
  }
  onFrame(cb) { this.cbs.push(cb); }
  _proj() {
    const w = this.host.clientWidth || 1, h = this.host.clientHeight || 1, a = w / h;
    this.persp.aspect = a; this.persp.updateProjectionMatrix();
    Object.assign(this.ortho, { left: -this.orthoH * a, right: this.orthoH * a, top: this.orthoH, bottom: -this.orthoH }); this.ortho.updateProjectionMatrix();
  }
  resize() { this.r.setSize(this.host.clientWidth || 1, this.host.clientHeight || 1); this.render(); }
  getMatrices() { this.cam.updateMatrixWorld(); return [this.cam.matrixWorldInverse.elements, this.cam.projectionMatrix.elements]; }

  fit(first) {
    const c = this.box.getCenter(new THREE.Vector3()), rad = this.box.getSize(new THREE.Vector3()).length() / 2 || 1;
    const dir = first ? new THREE.Vector3(1, 0.8, 1).normalize() : this.cam.position.clone().sub(this.controls.target).normalize();
    this._place(c, dir, rad / Math.sin(THREE.MathUtils.degToRad(this.persp.fov / 2)) * 1.05, rad);
  }
  _place(c, dir, dist, rad) {
    this.controls.target.copy(c);
    for (const cam of [this.persp, this.ortho]) { cam.position.copy(c).addScaledVector(dir, dist); cam.zoom = 1; cam.lookAt(c); }
    this.persp.near = rad / 500; this.persp.far = rad * 200; this.ortho.near = -rad * 20; this.ortho.far = rad * 20;
    this.orthoH = rad * 1.1; this.rad = rad; this.controls.update(); this.render();
  }
  reset() { this._place(this.box.getCenter(new THREE.Vector3()), this.initial.dir, this.initial.dist, this.rad); }
  setOrtho(on) {
    const t = this.controls.target, dist = this.cam.position.distanceTo(t), dir = this.cam.position.clone().sub(t).normalize();
    if (on) { this.orthoH = dist * Math.tan(THREE.MathUtils.degToRad(this.persp.fov / 2)); this.ortho.position.copy(this.cam.position); this.ortho.zoom = 1; }
    else this.persp.position.copy(t).addScaledVector(dir, dist / this.ortho.zoom);
    this.cam = on ? this.ortho : this.persp; this.cam.lookAt(t); this.controls.object = this.cam; this.controls.update(); this.render();
  }

  pickAt(x, y) {
    this.ray.setFromCamera(new THREE.Vector2(x / this.host.clientWidth * 2 - 1, -(y / this.host.clientHeight) * 2 + 1), this.cam);
    const hit = this.ray.intersectObjects(this.root.children, true).find(h => h.object.visible && this._clipOk(h.point));
    if (!hit) return null;
    let o = hit.object; while (o && !o.name && o.parent && o.parent !== this.scene) o = o.parent;
    return { id: (o.name ? o : hit.object).uuid, point: hit.point.toArray() };
  }
  _clipOk(p) { const pl = this.r.clippingPlanes[0]; return !pl || pl.distanceToPoint(p) >= 0; }
  _meshes(id) { const n = this.nodes.get(id), out = []; n && n.traverse(o => o.isMesh && out.push(o)); return out; }
  select(id) {
    this.sel = null;
    this.hl.forEach(m => { const c = m.material; m.material = m.userData.orig; delete m.userData.orig; [].concat(c).forEach(x => x.dispose()); }); this.hl = [];
    if (id) {
      this.sel = id;
      this._meshes(id).forEach(m => {
        m.userData.orig = m.material;
        const tint = x => { const c = x.clone(); if (c.emissive) c.emissive.setHex(0x10b5a8); return c; };
        m.material = Array.isArray(m.material) ? m.material.map(tint) : tint(m.material); this.hl.push(m);
      });
    }
    this.render();
  }
  _vis(list, v) { list.forEach(m => (m.visible = v)); this.render(); }
  hideSelected() { if (this.sel) this._vis(this._meshes(this.sel), false); }
  isolate() { if (!this.sel) return; this._vis(this.meshes, false); this._vis(this._meshes(this.sel), true); }
  showAll() { this._vis(this.meshes, true); }
  setVisible(id, v) { this._vis(this._meshes(id), v); }
  isVisible(id) { return this._meshes(id).some(m => m.visible); }

  getProps(id) {
    const n = this.nodes.get(id), sets = [], flat = (o, p, out, d = 0) => {
      for (const [k, v] of Object.entries(o || {})) {
        if (v && typeof v === 'object' && !Array.isArray(v) && d < 2) flat(v, p + k + '.', out, d + 1);
        else out.push([p + k, typeof v === 'object' ? JSON.stringify(v) : v]);
      }
    };
    const extras = []; n.traverse(o => flat(o.userData, '', extras));
    if (extras.length) sets.push({ name: 'userData / extras', props: extras });
    const ms = this._meshes(id), mats = [...new Set(ms.flatMap(m => [].concat(m.userData.orig || m.material)).map(x => x.name).filter(Boolean))];
    const tris = ms.reduce((s, m) => s + (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3, 0);
    sets.push({ name: 'Geometry', props: [['Meshes', ms.length], ['Triangles', Math.round(tris)], ...(mats.length ? [['Material', mats.join(', ')]] : [])] });
    const b = new THREE.Box3().setFromObject(n);
    return { name: n.name || null, id: n.uuid, type: n.type, globalId: null, sets, aabb: b.isEmpty() ? null : [...b.min.toArray(), ...b.max.toArray()] };
  }
  getRoots() { return this.root.children.map(c => this._n(c)); }
  getChildren(id) { return this.nodes.get(id).children.map(c => this._n(c)); }
  _n(o) { return { id: o.uuid, name: o.name || o.type, count: o.children.length }; }

  setSection({ on, axis, t, flip }) {
    if (!on) { this.r.clippingPlanes = []; return this.render(); }
    const n = new THREE.Vector3(); n.setComponent(axis, flip ? 1 : -1);
    const pos = this.box.min.getComponent(axis) + t * (this.box.max.getComponent(axis) - this.box.min.getComponent(axis));
    this.r.clippingPlanes = [new THREE.Plane(n, flip ? -pos : pos)]; this.render();
  }
  getInfo() { const b = this.box; return { format: 'GLB/GLTF (Three.js)', objects: this.nodes.size, extra: [['Meshes', this.meshes.length], ['Triangles', Math.round(this.tris)]], aabb: [...b.min.toArray(), ...b.max.toArray()] }; }
  destroy() {
    this.ro.disconnect(); this.controls.dispose(); cancelAnimationFrame(this._raf);
    this.root && this.root.traverse(o => {
      if (!o.isMesh) return;
      o.geometry.dispose();
      [].concat(o.material).forEach(m => { Object.values(m).forEach(v => v && v.isTexture && v.dispose()); m.dispose(); });
    });
    this.scene.clear(); this.r.dispose(); this.r.forceContextLoss(); this.canvas.remove();
  }
}
