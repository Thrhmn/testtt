// xeokit adapter for XKT (converted IFC) models. Same interface as GlbAdapter.
import { Viewer, XKTLoaderPlugin, SectionPlanesPlugin } from 'xeokit';

export class XktAdapter {
  constructor(host) {
    this.canvas = document.createElement('canvas');
    host.appendChild(this.canvas);
    this.viewer = new Viewer({ canvasElement: this.canvas, transparent: false, backgroundColor: [0.04, 0.08, 0.14] });
    this.scene = this.viewer.scene;
    this.camera = this.scene.camera;
    const m = this.scene.selectedMaterial;
    m.fill = true; m.fillColor = [0.13, 0.83, 0.77]; m.fillAlpha = 0.6; m.edges = true; m.edgeColor = [0.13, 0.83, 0.77];
    const cc = this.viewer.cameraControl;
    cc.navMode = 'orbit'; cc.followPointer = true; cc.smartPivot = true; // 1-finger orbit, 2-finger pinch/pan, wheel zoom
    this.loader = new XKTLoaderPlugin(this.viewer);
    this.sections = new SectionPlanesPlugin(this.viewer, { overlayEnabled: false });
    this.sel = null;
  }

  load(url, name, onProgress) {
    return new Promise((resolve, reject) => {
      this.model = this.loader.load({ id: 'model', src: url, edges: true });
      this.model.on('loaded', () => {
        if (!Object.keys(this.scene.objects).length) return reject(new Error('The file contains no objects.'));
        this.fit(); this.initial = this._cam(); resolve();
      });
      this.model.on('error', e => reject(new Error(String(e || 'XKT could not be parsed'))));
    });
  }

  _cam() { const c = this.camera; return { eye: [...c.eye], look: [...c.look], up: [...c.up] }; }
  _diag() { const a = this.scene.aabb; return Math.hypot(a[3] - a[0], a[4] - a[1], a[5] - a[2]); }
  fit() { this.viewer.cameraFlight.jumpTo({ aabb: this.scene.aabb }); if (this.camera.projection === 'ortho') this.camera.ortho.scale = this._diag() * 1.1; }
  reset() { Object.assign(this.camera, this.initial); if (this.camera.projection === 'ortho') this.camera.ortho.scale = this._diag() * 1.1; }
  setOrtho(on) { this.camera.projection = on ? 'ortho' : 'perspective'; if (on) this.camera.ortho.scale = this._diag() * 1.1; }
  onFrame(cb) { this.scene.on('tick', cb); }
  getMatrices() { return [this.camera.viewMatrix, this.camera.projMatrix]; }
  resize() {}

  pickAt(x, y) {
    const h = this.scene.pick({ canvasPos: [x, y], pickSurface: true });
    return h && h.entity ? { id: h.entity.id, point: h.worldPos ? [...h.worldPos] : null } : null;
  }
  _ids(id) {
    const mo = this.viewer.metaScene.metaObjects[id];
    return mo ? mo.getObjectIDsInSubtree() : [id];
  }
  select(id) {
    this.scene.setObjectsSelected(this.scene.selectedObjectIds, false);
    this.sel = id;
    if (id) this.scene.setObjectsSelected(this._ids(id), true);
  }
  hideSelected() { if (this.sel) { this.scene.setObjectsVisible(this._ids(this.sel), false); } }
  isolate() { if (!this.sel) return; this.scene.setObjectsVisible(this.scene.visibleObjectIds, false); this.scene.setObjectsVisible(this._ids(this.sel), true); }
  showAll() { this.scene.setObjectsVisible(this.scene.objectIds, true); }
  setVisible(id, v) { this.scene.setObjectsVisible(this._ids(id), v); }
  isVisible(id) { return this._ids(id).some(i => this.scene.objects[i] && this.scene.objects[i].visible); }

  getProps(id) {
    const mo = this.viewer.metaScene.metaObjects[id];
    const ids = this._ids(id).filter(i => this.scene.objects[i]);
    const sets = mo && mo.propertySets ? mo.propertySets.map(ps => ({
      name: ps.name || ps.type || 'Property set',
      props: (ps.properties || []).map(p => [p.name, p.value])
    })) : [];
    return {
      name: mo ? mo.name : id, id, type: mo ? mo.type : null,
      globalId: mo ? mo.originalSystemId || null : null,
      sets, aabb: ids.length ? this.scene.getAABB(ids) : null
    };
  }
  getRoots() { const mm = Object.values(this.viewer.metaScene.metaModels)[0]; return mm && mm.rootMetaObject ? [this._n(mm.rootMetaObject)] : []; }
  getChildren(id) { const mo = this.viewer.metaScene.metaObjects[id]; return mo && mo.children ? mo.children.map(c => this._n(c)) : []; }
  _n(mo) { return { id: mo.id, name: mo.name || mo.type, count: mo.children ? mo.children.length : 0 }; }

  setSection({ on, axis, t, flip }) {
    const a = this.scene.aabb, pos = [(a[0] + a[3]) / 2, (a[1] + a[4]) / 2, (a[2] + a[5]) / 2], dir = [0, 0, 0];
    pos[axis] = a[axis] + t * (a[axis + 3] - a[axis]); dir[axis] = flip ? 1 : -1;
    if (!this.sp) { if (!on) return; this.sp = this.sections.createSectionPlane({ id: 'sp', pos, dir }); }
    this.sp.pos = pos; this.sp.dir = dir; this.sp.active = on;
  }
  getInfo() {
    const mm = Object.values(this.viewer.metaScene.metaModels)[0];
    return { format: 'XKT (xeokit)', objects: Object.keys(this.scene.objects).length, extra: [['Meta objects', mm ? Object.keys(this.viewer.metaScene.metaObjects).length : 0]], aabb: this.scene.aabb };
  }
  destroy() { this.viewer.destroy(); this.canvas.remove(); }
}
